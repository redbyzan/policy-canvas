import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { hash } from './policy.mjs';
import { OnboardError, assertPlainDirectories, imageSize, readRepoFile, reject } from './onboard-files.mjs';
import { policyFromFile } from './onboard-gherkin.mjs';
import { renderBoard } from './onboard-board.mjs';
import { htmlScreenFilename, htmlScreenTotalLimit, readHtmlScreen } from './html-screen.mjs';

export { OnboardError };
export const OWNER = 'policy-canvas-onboard';
const LIMITS = { frames: 300, capture: 6 * 2 ** 20, total: 160 * 2 ** 20, evidence: 2 * 2 ** 20, policy: 512 * 1024, manifest: 2 * 2 ** 20 };
const KINDS = new Map([['product', '제품 화면'], ['design-system', '디자인 시스템'], ['token', '디자인 토큰'], ['component', '컴포넌트 미리보기']]);
const text = (value, label, max) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\0\r\n]/.test(value)) reject(label + ' 값을 확인해 주세요.');
  return value.trim();
};
const record = (value, label) => value && typeof value === 'object' && !Array.isArray(value) ? value : reject(label + ' 형식을 확인해 주세요.');
const list = (value, label, max = 1000) => Array.isArray(value) && value.length <= max ? value : reject(label + ' 목록을 확인해 주세요.');
const FRAME_ID = /^[a-z0-9-]{1,100}$/;
const POLICY_ID = /^(?:registry:)?[a-z0-9][a-z0-9.-]{0,98}$/;
const PROPOSAL_FIELDS = [['title', 90], ['scenario', 100], ['given', 280], ['when', 280], ['then', 280]];

function evidence(root, paths, label) {
  return list(paths ?? [], label, 40).map(path => {
    const bytes = readRepoFile(root, path, label, LIMITS.evidence);
    return { path, sha256: hash(bytes) };
  });
}

export function buildOnboarding(root, manifestPath) {
  const raw = readRepoFile(root, manifestPath, '--manifest', LIMITS.manifest);
  let manifest;
  try { manifest = JSON.parse(raw.toString('utf8')); } catch { reject('manifest JSON을 해석하지 못했습니다.'); }
  record(manifest, 'manifest');
  if (manifest.version !== 1) reject('manifest.version은 1이어야 합니다.');
  const project = record(manifest.project, 'project');
  if (typeof project.id !== 'string' || project.id.length > 64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(project.id) ||
      typeof project.commit !== 'string' || !/^[0-9a-f]{40}$/.test(project.commit)) {
    reject('project.id(소문자·숫자·하이픈)와 40자리 project.commit이 필요합니다.');
  }
  const name = text(project.name, 'project.name', 80);

  const policies = new Map();
  for (const entry of list(manifest.policies ?? [], 'policies')) {
    const { id, file } = record(entry, 'policies[]');
    if (typeof id !== 'string' || !POLICY_ID.test(id) || policies.has(id)) reject('정책 ID가 올바르지 않거나 중복됩니다: ' + id);
    const bytes = readRepoFile(root, file, '정책', LIMITS.policy);
    const { title, markdown } = policyFromFile(file, bytes);
    policies.set(id, { id, title, markdown, status: '등록 정책', source: file, scenarios: [], sourceSha256: hash(bytes) });
  }

  const frames = [];
  const htmlScreens = [];
  const htmlFiles = {};
  const frameIds = new Set();
  const linked = new Set();
  let total = 0;
  let htmlTotal = 0;
  const entries = list(manifest.frames, 'frames', LIMITS.frames);
  if (!entries.length) reject('frames가 하나 이상 필요합니다.');
  for (const entry of entries) {
    const frame = record(entry, 'frames[]');
    if (typeof frame.id !== 'string' || !FRAME_ID.test(frame.id) || frameIds.has(frame.id)) reject('화면 ID가 올바르지 않거나 중복됩니다: ' + frame.id);
    frameIds.add(frame.id);
    const surface = KINDS.get(frame.kind) ?? reject(frame.id + ': kind는 ' + [...KINDS.keys()].join(', ') + ' 중 하나여야 합니다.');
    const commit = frame.commit ?? project.commit;
    if (!/^[0-9a-f]{40}$/.test(commit)) reject(frame.id + ': commit을 확인해 주세요.');
    const sources = evidence(root, frame.sources, frame.id + ' 출처');
    if (!sources.length) reject(frame.id + ': 출처 경로(sources)가 필요합니다.');
    const links = list(frame.policies ?? [], frame.id + ' policies');
    for (const link of links) {
      if (!policies.has(link)) reject(frame.id + ': 등록되지 않은 정책을 연결했습니다: ' + link);
      linked.add(link);
    }
    const base = { id: frame.id, title: text(frame.title, frame.id + ' 제목', 90), surface, kind: frame.kind,
      device: text(frame.device ?? '웹', frame.id + ' device', 30), notes: text(frame.notes, frame.id + ' 설명', 400),
      commit, sources, policyIds: [...new Set(links)],
      designRefs: [...new Set(list(frame.designRefs ?? [], frame.id + ' 디자인 연결', 40))], capture: false };
    if (frame.capture && frame.gap) reject(frame.id + ': 캡처와 공백 사유 중 하나만 지정해 주세요.');
    if (frame.capture) {
      const { file, sha256 } = record(frame.capture, frame.id + ' capture');
      const bytes = readRepoFile(root, file, frame.id + ' 캡처', LIMITS.capture);
      total += bytes.length;
      if (total > LIMITS.total) reject('캡처 전체 용량이 한도를 넘었습니다.');
      if (hash(bytes) !== sha256) reject(frame.id + ': 캡처 지문이 일치하지 않습니다.');
      const { type, width, height } = imageSize(bytes);
      if (![width, height].every(n => Number.isInteger(n) && n >= 16 && n <= 8000)) reject(frame.id + ': 캡처 크기를 확인해 주세요.');
      frames.push({ ...base, capture: true, artifact: sha256, captureFile: file, width, height, image: 'data:' + type + ';base64,' + bytes.toString('base64') });
    } else {
      const gap = frame.html !== undefined && frame.gap === undefined ? '캔버스에서 HTML 열기' :
        text(frame.gap, frame.id + ' 캡처 공백 사유(gap)', 300);
      frames.push({ ...base, gap, artifact: hash(JSON.stringify([frame.id, gap, sources])) });
    }
    if (frame.html !== undefined) {
      if (frame.kind !== 'product') reject(frame.id + ': 제품 화면에만 편집 가능한 HTML을 등록합니다.');
      const { file, sha256, regions, spacing, width = 1200, height = 800 } = record(frame.html, frame.id + ' HTML');
      if (![width, height].every(value => Number.isInteger(value) && value >= 16 && value <= 8000)) {
        reject(frame.id + ': HTML 화면 크기를 확인해 주세요.');
      }
      const registered = readHtmlScreen(root, file, frame.id, sha256, regions, spacing);
      htmlTotal += registered.bytes;
      if (htmlTotal > htmlScreenTotalLimit) reject('등록할 HTML의 전체 용량이 한도를 넘었습니다.');
      htmlFiles[htmlScreenFilename(frame.id)] = registered.html;
      htmlScreens.push({ frameId: frame.id, sha256: registered.sha256, regions: registered.regions,
        ...(spacing === undefined ? {} : { spacing: registered.spacing }) });
      const current = frames.at(-1);
      if (current.capture) current.captureSha256 = current.artifact;
      else Object.assign(current, { width, height });
      current.html = true;
      current.artifact = registered.sha256;
    }
  }

  const indexed = new Map(frames.map(frame => [frame.id, frame]));
  for (const frame of frames) {
    for (const reference of frame.designRefs) {
      const target = indexed.get(reference);
      if (!target || target.id === frame.id || target.kind === 'product') {
        reject(frame.id + ': 디자인 연결은 별도의 디자인 시스템·토큰·컴포넌트 프레임을 가리켜야 합니다.');
      }
    }
  }
  if (!frames.some(frame => frame.capture || frame.html)) reject('첫 캔버스에 표시할 캡처 또는 HTML이 하나 이상 필요합니다.');

  const proposals = [];
  const proposalIds = new Set();
  for (const entry of list(manifest.proposals ?? [], 'proposals')) {
    const item = record(entry, 'proposals[]');
    const frame = indexed.get(item.frame);
    if (typeof item.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,99}$/.test(item.id) || proposalIds.has(item.id) || !frame) {
      reject('검토 초안의 ID 또는 연결 화면을 확인해 주세요: ' + item.id);
    }
    proposalIds.add(item.id);
    const input = Object.fromEntries(PROPOSAL_FIELDS.map(([key, max]) => [key, text(item[key], item.id + ' ' + key, max)]));
    if (Object.values(input).some(value => /[\u0000-\u001f"]|수\s*있|가능하|가능할/.test(value))) {
      reject(item.id + ': 검토 초안에는 한 줄의 구체적인 표현을 사용해 주세요.');
    }
    const proof = evidence(root, item.evidence, item.id + ' 근거');
    if (!proof.length) reject(item.id + ': 근거 파일이 필요합니다.');
    proposals.push({ id: item.id, frameId: frame.id, input, label: '검토 초안', evidence: proof,
      source: { commit: frame.commit, captureSha256: frame.capture ? frame.captureSha256 ?? frame.artifact : null, frameArtifact: frame.artifact } });
  }

  const coverage = record(manifest.coverage ?? {}, 'coverage');
  const standards = list(coverage.standards ?? [], 'coverage.standards').map(entry => {
    const item = record(entry, 'standards[]');
    const proof = evidence(root, item.evidence, 'standards 근거');
    return { id: text(item.id, 'standard id', 80), label: text(item.label, 'standard label', 120), evidence: proof };
  });
  const unobserved = list(coverage.unobserved ?? [], 'coverage.unobserved').map(entry =>
    ({ item: text(entry?.item, 'unobserved item', 120), reason: text(entry?.reason, 'unobserved reason', 300) }));

  const catalog = { frames, policies: [...policies.values()], proposals, specimens: [] };
  const board = renderBoard(name, project.commit, catalog);
  const boardSha = hash(board);
  const report = {
    frames: frames.length, captured: frames.filter(frame => frame.capture).length,
    ...(htmlScreens.length ? { html: htmlScreens.length } : {}),
    gaps: frames.filter(frame => !frame.capture).map(frame => ({ id: frame.id, reason: frame.gap })),
    policies: policies.size, unlinkedPolicies: [...policies.keys()].filter(id => !linked.has(id)), proposals: proposals.length,
    standardsWithEvidence: standards.filter(item => item.evidence.length).map(item => item.id),
    standardsUnobserved: standards.filter(item => !item.evidence.length).map(item => item.id), unobserved,
  };
  const projectJson = { name, commit: project.commit, artifact: boardSha, canvas: { board: boardSha },
    ...(htmlScreens.length ? { htmlScreens } : {}),
    onboarding: { id: project.id, manifestSha256: hash(raw), standards, ...report } };
  return { id: project.id, board, boardSha, projectJson: JSON.stringify(projectJson, null, 2) + '\n', report, htmlFiles };
}

// Content-addressed, owner-marked location; an existing folder is only reused when byte-identical.
export function writeOnboarding(root, built) {
  const segments = ['.policy-canvas', 'onboarded', built.id, hash(built.projectJson).slice(0, 16)];
  assertPlainDirectories(root, segments);
  const directory = resolve(root, ...segments);
  const files = { 'canvas.html': built.board, 'project.json': built.projectJson, ...built.htmlFiles,
    '.owner.json': JSON.stringify({ tool: OWNER, project: built.id, board: built.boardSha }) + '\n' };
  if (existsSync(directory)) {
    if (lstatSync(directory).isSymbolicLink()) reject('출력 폴더가 심볼릭 링크입니다.');
    for (const [name, body] of Object.entries(files)) {
      const file = resolve(directory, name);
      if (!lstatSync(file, { throwIfNoEntry: false })?.isFile() || readFileSync(file, 'utf8') !== body) {
        reject('기존 출력 폴더의 내용이 다릅니다. 다른 폴더는 덮어쓰지 않습니다: ' + segments.join('/'));
      }
    }
    return { directory: segments.join('/'), created: false };
  }
  mkdirSync(dirname(directory), { recursive: true, mode: 0o700 });
  const temporary = mkdtempSync(directory + '.tmp-');
  try {
    for (const [name, body] of Object.entries(files)) writeFileSync(resolve(temporary, name), body, { flag: 'wx', mode: 0o600 });
    try {
      renameSync(temporary, directory);
    } catch (error) {
      if (error.code === 'EEXIST' || error.code === 'ENOTEMPTY') return writeOnboarding(root, built);
      throw error;
    }
    return { directory: segments.join('/'), created: true };
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

export function isOwnedBuild(root, directory, id) {
  if (typeof directory !== 'string') return false;
  const segments = directory.split('/');
  if (segments.length !== 4 || segments[0] !== '.policy-canvas' || segments[1] !== 'onboarded' ||
      segments[2] !== id || !/^[0-9a-f]{16}$/.test(segments[3])) return false;
  assertPlainDirectories(root, segments);
  try {
    const owner = JSON.parse(readRepoFile(root, directory + '/.owner.json', '소유 표시', 1000));
    return owner.tool === OWNER && owner.project === id &&
      owner.board === hash(readRepoFile(root, directory + '/canvas.html', '기존 보드', 230 * 2 ** 20));
  } catch {
    return false;
  }
}
