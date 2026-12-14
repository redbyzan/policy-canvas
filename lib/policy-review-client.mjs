import { createHmac } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { z } from 'zod';

export const projectIdSchema = z.string().min(1).max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const screenIdSchema = z.string().regex(/^[a-z0-9-]{1,100}$/);
export const digestSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const project = z.object({ id: projectIdSchema, name: z.string() });
export const screen = z.object({ id: screenIdSchema, title: z.string() });
export const approval = z.object({ digest: digestSchema, at: z.string(), actor: z.string().optional(), channel: z.string().optional() });
const approvalResponse = z.object({ created: z.boolean(), approval });
const review = z.object({
  title: z.string(), source: z.string(), digest: digestSchema,
  status: z.enum(['pending', 'approved', 'declined', 'stale']), approvedAt: z.string().nullable(),
  declinedAt: z.string().optional(),
  approval: z.object({ at: z.string(), actor: z.string().optional(), channel: z.string().optional() }).nullish(),
});
export const reviewScreen = screen.extend({ artifact: digestSchema.optional() });
export const reviewResult = z.object({
  project, screen: reviewScreen, review: review.nullable(), previousApproval: approval.nullable(),
  revision: z.number().int().nonnegative().optional(),
});

export function localOrigin(value) {
  if (typeof value !== 'string' || !/^http:\/\/127\.0\.0\.1:\d{1,5}\/?$/.test(value)) {
    throw new Error('Use a Policy Canvas origin in the form http://127.0.0.1:<port>.');
  }
  return new URL(value).origin;
}

export function localCanvas(origin, { serverErrors = false, timeoutMs = 4000 } = {}) {
  return async (path, schema, options = {}) => {
    let response;
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    try {
      response = await fetch(new URL(path, origin), {
        ...options,
        headers: { Accept: 'application/json', ...options.headers },
        redirect: 'error',
        signal,
      });
    } catch {
      options.signal?.throwIfAborted();
      throw new Error('Policy Canvas could not be reached at ' + origin + '. Start the project instance or check its port.');
    }
    if (!response.ok && serverErrors) {
      const data = await response.json().catch(() => null);
      if (typeof data?.error === 'string' && data.error) throw new Error(data.error);
    }
    if (response.status === 404) throw new Error('The project, screen, or review service was not found on this Policy Canvas instance.');
    if (!response.ok) throw new Error('Policy Canvas returned HTTP ' + response.status + '.');
    try { return schema.parse(await response.json()); }
    catch { throw new Error('The running Policy Canvas instance returned an incompatible review response.'); }
  };
}

/** The bytes both sides sign. The secret itself never leaves the machine's files. */
export const cliApprovalMessage = ({ origin, projectId, screenId, digest, revision, at }) =>
  ['policy-canvas-cli-approval-v1', origin, projectId, screenId, digest, String(revision), String(at)].join('\n');
export const signCliApproval = (proof, fields) => createHmac('sha256', Buffer.from(proof, 'hex')).update(cliApprovalMessage(fields)).digest('hex');

export const developmentCompletionMessage = ({ origin, projectId, requestId, version, at }) =>
  ['policy-canvas-development-completion-v1', origin, projectId, requestId, version, String(at)].join('\n');
export const signDevelopmentCompletion = (proof, fields) =>
  createHmac('sha256', Buffer.from(proof, 'hex')).update(developmentCompletionMessage(fields)).digest('hex');

/** Reads the mode-0600 project proof; refuses links, loose modes, other owners and malformed content. */
export function readCliProof(file) {
  let descriptor;
  try { descriptor = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK); }
  catch { throw new Error('이 프로젝트의 CLI 승인 권한 파일을 열 수 없습니다. `policy-canvas dev`를 다시 실행해 주세요.'); }
  try {
    const stat = fstatSync(descriptor);
    if (!process.getuid || !stat.isFile() || (stat.mode & 0o077) !== 0 || stat.uid !== process.getuid()) {
      throw new Error('CLI 승인 권한 파일은 현재 사용자 소유의 0600 파일이어야 합니다.');
    }
    if (stat.size < 64 || stat.size > 66) throw new Error('CLI 승인 권한 파일 형식을 확인해 주세요.');
    const proof = readFileSync(descriptor, 'utf8').trim();
    if (!/^[a-f0-9]{64}$/.test(proof)) throw new Error('CLI 승인 권한 파일 형식을 확인해 주세요.');
    return proof;
  } finally { closeSync(descriptor); }
}

const CONTROLS = new RegExp('[\\u0000-\\u0008\\u000b-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u2028-\\u202e\\u2066-\\u2069\\ufeff]', 'gu');

/** Makes untrusted text safe to print: controls and bidi/zero-width characters become visible ⟦U+XXXX⟧ markers. Display only. */
export function terminalText(value) {
  let altered = 0;
  const text = String(value).replace(CONTROLS, character => {
    altered++;
    return '⟦U+' + character.codePointAt(0).toString(16).toUpperCase().padStart(4, '0') + '⟧';
  });
  return { text, altered };
}

export async function readReview(origin, projectId, screenId, signal) {
  const request = localCanvas(origin);
  const snapshot = await request('/p/' + projectId + '/api/agent-review?screen=' + screenId, reviewResult, { signal });
  if (snapshot.project.id !== projectId || snapshot.screen.id !== screenId) {
    throw new Error('The review response does not match the requested project and screen.');
  }
  if (snapshot.revision === undefined) throw new Error('이 Policy Canvas 서버는 CLI 승인을 지원하지 않습니다. 패키지를 업데이트해 주세요.');
  return snapshot;
}

/** Resolves --project/--screen, falling back to the only project or screen of the instance. */
export async function resolveTarget(origin, { project: projectOption, screen: screenOption }) {
  const request = localCanvas(origin);
  let projectId = projectOption;
  if (!projectId) {
    const { projects } = await request('/api/projects', z.object({ projects: z.array(project) }));
    if (projects.length !== 1) throw new Error('--project <프로젝트 ID>를 지정해 주세요. (' + projects.map(item => item.id).join(', ') + ')');
    projectId = projects[0].id;
  }
  if (!projectIdSchema.safeParse(projectId).success) throw new Error('--project 값을 확인해 주세요.');
  let screenId = screenOption;
  if (!screenId) {
    const { screens } = await request('/p/' + projectId + '/api/agent-review', z.object({ project, screens: z.array(screen) }));
    if (screens.length !== 1) throw new Error('--screen <화면 ID>를 지정해 주세요. (' + screens.map(item => item.id).join(', ') + ')');
    screenId = screens[0].id;
  }
  if (!screenIdSchema.safeParse(screenId).success) throw new Error('--screen 값을 확인해 주세요.');
  return { projectId, screenId };
}

export function renderReview(snapshot, write) {
  const { review: current } = snapshot;
  const name = terminalText(snapshot.project.name), screenTitle = terminalText(snapshot.screen.title);
  write('프로젝트: ' + snapshot.project.id + ' · ' + name.text + '\n화면: ' + snapshot.screen.id + ' · ' + screenTitle.text + '\n');
  if (!current) { write('이 화면에는 검토할 초안이 없습니다.\n'); return; }
  const title = terminalText(current.title), source = terminalText(current.source);
  const label = { pending: '승인 대기', approved: '승인됨', declined: '거절됨', stale: '현재 빌드에서 승인할 수 없음' }[current.status];
  write('제목: ' + title.text + '\n상태: ' + label + ' (' + current.status + ')\n리비전: ' + snapshot.revision + '\n지문: ' + current.digest + '\n');
  if (current.approval?.actor || current.approvedAt) {
    write('승인 기록: ' + auditText(current.approval ?? { at: current.approvedAt }) + '\n');
  }
  write('--- Gherkin 원문 ---\n' + source.text.split('\n').map(line => '│ ' + line).join('\n') + '\n--- 끝 ---\n');
  const altered = name.altered + screenTitle.altered + title.altered + source.altered;
  if (altered) write('주의: 제어·보이지 않는 문자 ' + altered + '개를 ⟦U+XXXX⟧로 표시했습니다. 저장된 원문은 바뀌지 않았습니다.\n');
}

function auditText({ at, actor, channel }) {
  return [at, actor, channel].filter(Boolean).map(item => terminalText(item).text).join(' · ');
}

export async function reviewCommand({ origin, projectId, screenId, write }) {
  const snapshot = await readReview(origin, projectId, screenId);
  renderReview(snapshot, write);
  const current = snapshot.review;
  if (current?.status === 'pending') {
    write('승인하려면 위 내용을 확인한 뒤: policy-canvas approve --project ' + projectId + ' --screen ' + screenId +
      ' --digest ' + current.digest + ' --revision ' + snapshot.revision + ' --url ' + origin + '\n');
  }
  return 0;
}

/** Exit 0 only when exactly this digest is the approved current version. */
export async function statusCommand({ origin, projectId, screenId, digest, write }) {
  const { review: current } = await readReview(origin, projectId, screenId);
  const state = current?.digest === digest ? current.status : current ? 'changed' : 'missing';
  const detail = { approved: '이 지문은 현재 승인되어 있습니다.', pending: '아직 승인되지 않았습니다. `review`로 확인한 뒤 `approve`를 실행하세요.',
    stale: '현재 빌드에서 승인할 수 없는 버전입니다.', changed: '초안이 바뀌었습니다. 현재 지문: ' + current?.digest,
    missing: '이 화면에는 초안이 없습니다.' }[state];
  write('상태: ' + state + ' — ' + detail + '\n');
  return state === 'approved' ? 0 : 1;
}

function ask(input, output, prompt) {
  return new Promise(resolve => {
    const lines = createInterface({ input, output, terminal: false });
    let answered = false;
    lines.once('line', line => { answered = true; lines.close(); resolve(line); });
    lines.once('close', () => { if (!answered) resolve(null); });
    output.write(prompt);
  });
}

/**
 * Interactive approval. Everything fails closed: no TTY, wrong digest/revision, stale state, no typed confirmation,
 * or EOF/Ctrl-C all leave the stored approval untouched.
 */
export async function approveCommand({ origin, projectId, screenId, digest, revision, proof, input, output, interactive }) {
  const write = text => output.write(text);
  const say = (text, code) => { write(text + '\n'); return code; };
  const first = await readReview(origin, projectId, screenId);
  const current = first.review;
  if (!current) return say('승인할 초안이 없습니다. 아무것도 기록하지 않았습니다.', 1);
  if (current.digest !== digest) return say('지문이 다릅니다. 현재 지문은 ' + current.digest + '입니다. `review`를 다시 실행하세요. 기록하지 않았습니다.', 1);
  if (current.status === 'approved') {
    return say('이미 승인된 버전입니다' + (current.approvedAt ? ' (' + auditText(current.approval ?? { at: current.approvedAt }) + ')' : '') +
      '. 기록을 바꾸지 않았습니다.', 0);
  }
  if (current.status !== 'pending') return say('이 버전은 현재 빌드에서 승인할 수 없습니다. 기록하지 않았습니다.', 1);
  if (first.revision !== revision) return say('리비전이 다릅니다. 현재 리비전은 ' + first.revision + '입니다. `review`를 다시 실행하세요. 기록하지 않았습니다.', 1);
  if (!interactive) return say('승인은 사람이 터미널에서 직접 확인해야 합니다. 비대화형 입력에서는 기록하지 않습니다.', 1);

  renderReview(first, write);
  const answer = await ask(input, output, '\n이 정확한 버전을 승인하려면 "approve ' + digest.slice(0, 8) + '"를 입력하세요. 그 외 입력은 취소됩니다: ');
  if (answer === null || answer.trim() !== 'approve ' + digest.slice(0, 8)) {
    return say('\n승인을 확인하지 않았습니다. 아무것도 기록하지 않았습니다.', 1);
  }

  const latest = await readReview(origin, projectId, screenId);
  if (latest.review?.digest !== digest || latest.revision !== revision) {
    return say('확인하는 동안 정책이 바뀌었습니다. 기록하지 않았습니다. `review`로 새 버전을 확인한 뒤 다시 실행해 주세요.', 1);
  }
  const at = Date.now();
  const fields = { origin, projectId, screenId, digest, revision, at };
  let response;
  try {
    response = await fetch(new URL('/p/' + projectId + '/api/cli-approval', origin), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(4000),
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ screenId, digest, revision, at, proof: signCliApproval(proof, fields) }),
    });
  } catch { return say('Policy Canvas에 연결하지 못했습니다. 승인 기록 여부는 `review-status`로 확인하세요.', 1); }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const stale = response.status === 409;
    return say((stale ? '서버가 변경을 감지해 승인을 거절했습니다. 기록하지 않았습니다. `review` 후 다시 실행해 주세요. ' : '승인이 거절되었습니다 (HTTP ' + response.status + '). ') +
      terminalText(body.error ?? '').text, 1);
  }
  const result = approvalResponse.safeParse(body);
  if (!result.success || result.data.approval.digest !== digest) {
    return say('승인 응답을 확인하지 못했습니다. 기록 여부는 `review-status`로 확인하세요.', 1);
  }
  return say((result.data.created ? '승인을 기록했습니다.' : '이 버전의 기존 승인 기록을 사용했습니다.') +
    ' ' + auditText(result.data.approval), 0);
}
