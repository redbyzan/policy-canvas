import { HttpError, reject } from './http.js';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface HandoffInput {
  repository: string;
  id: string;
  title: string;
  issueMarkdown: string;
  files: Record<string, string>;
}
type Json = Record<string, unknown>;
type Verify = () => void;
type GitHubRequest = (path: string, body?: Json, paginate?: boolean) => Promise<unknown>;
const reservedBranch = 'codex/canvas-handoff/';
// Typed artifact sets: a screen-policy handoff carries the offline prototype, an
// operation-policy handoff carries the verified contract and server-side review.
const artifactSets = [
  ['policy.feature', 'prototype.html', 'manifest.json'],
  ['policy.feature', 'contract.json', 'review.json', 'manifest.json'],
];
function artifactSet(files: HandoffInput['files']): readonly string[] {
  const names = Object.keys(files).sort();
  const set = artifactSets.find(names2 => [...names2].sort().join('\0') === names.join('\0'));
  if (!set) failure('전달할 파일의 형식과 크기를 확인해 주세요.');
  return set;
}
const idPattern = /^[0-9a-f]{64}$/;
const shaPattern = /^[0-9a-f]{40}$/;
const retryDelayMs = 120_000;

export class HandoffError extends Error {
  constructor(readonly status: number, message: string, readonly githubStatus?: number) { super(message); }
}
function failure(message: string, status = 409): never { throw new HandoffError(status, message); }
function validSha(value: unknown): string {
  if (typeof value !== 'string' || !shaPattern.test(value)) failure('GitHub에서 유효한 커밋과 파일 지문을 확인하지 못했습니다.', 502);
  return value;
}
function object(value: unknown): Json {
  if (!value || typeof value !== 'object' || Array.isArray(value)) failure('GitHub 응답을 확인하지 못했습니다.', 502);
  return value as Json;
}
async function gh(path: string, body?: Json, paginate = false): Promise<unknown> {
  const args = ['api', '--hostname', 'github.com'];
  if (paginate) args.push('--paginate', '--slurp');
  if (body) args.push('--method', 'POST', '--input', '-');
  args.push(path);
  return new Promise((resolve, reject) => {
    const child = spawn('gh', args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1' },
      timeout: 45_000, killSignal: 'SIGKILL',
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (part: string) => {
      if (stdout.length + part.length > 16 * 1024 * 1024) {
        reject(new HandoffError(502, 'GitHub 응답이 너무 큽니다.'));
        child.kill('SIGKILL');
      } else stdout += part;
    });
    child.stderr.setEncoding('utf8').on('data', (part: string) => { if (stderr.length < 4096) stderr += part; });
    child.stdin.on('error', () => { /* The command exit closes the request. */ });
    child.on('error', () => reject(new HandoffError(503, '로컬에서 gh를 실행하지 못했습니다. 설치와 로그인을 확인해 주세요.')));
    child.on('close', code => {
      if (code === 0) {
        try { resolve(JSON.parse(stdout)); }
        catch { reject(new HandoffError(502, 'GitHub 응답을 확인하지 못했습니다.')); }
      } else {
        const status = Number(/\(HTTP (\d{3})\)/.exec(stderr)?.[1]) || undefined;
        reject(new HandoffError(status === 401 || status === 403 || status === 404 ? 403 : 502,
          status === 401 || status === 403 || status === 404
            ? 'GitHub 로그인과 비공개 저장소 권한을 확인해 주세요.'
            : 'GitHub 요청을 완료했는지 확인하지 못했습니다. 저장소에서 상태를 확인한 뒤 다시 시도해 주세요.', status));
      }
    });
    child.stdin.end(body ? JSON.stringify(body) : undefined);
  });
}

export async function inspectHandoffRepository(repository: string, request: GitHubRequest = gh) {
  if (!/^[a-z0-9][a-z0-9-]*\/[a-z0-9_][a-z0-9_.-]*$/i.test(repository)) failure('프로젝트에 GitHub 저장소를 연결해 주세요.');
  const repo = object(await request('repos/' + repository));
  const canPush = repo.permissions && typeof repo.permissions === 'object' && 'push' in repo.permissions && repo.permissions.push === true;
  if (typeof repo.full_name !== 'string' || repo.full_name.toLowerCase() !== repository.toLowerCase() ||
      repo.private !== true || repo.visibility !== 'private' || repo.has_issues !== true ||
      repo.archived === true || repo.disabled === true || !canPush ||
      typeof repo.default_branch !== 'string' || !repo.default_branch || repo.default_branch.startsWith(reservedBranch)) {
    failure('비공개 저장소의 파일 쓰기와 Issues 사용 권한을 확인해 주세요.', 403);
  }
  await request('repos/' + repository + '/issues?state=all&per_page=1');
  return { repository: repo.full_name, defaultBranch: repo.default_branch };
}

function blobId(value: string) {
  const bytes = Buffer.from(value, 'utf8');
  return createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
}
async function existingRef(request: GitHubRequest, base: string, ref: string) {
  try { return validSha(object(object(await request(base + '/git/ref/heads/' + ref)).object).sha); }
  catch (error) {
    if (error instanceof HandoffError && error.githubStatus === 404) return;
    throw error;
  }
}
async function verifyFiles(request: GitHubRequest, base: string, path: string, commit: string, files: HandoffInput['files']) {
  const fileNames = artifactSet(files);
  const entries = await request(base + '/contents/' + path + '?ref=' + commit);
  if (!Array.isArray(entries) || entries.length !== fileNames.length ||
      !fileNames.every(name => entries.some(entry =>
        entry && entry.type === 'file' && entry.name === name && entry.sha === blobId(files[name]!)))) {
    failure('이미 있는 요청의 파일이 승인본과 일치하지 않습니다. 저장소의 요청 브랜치를 확인해 주세요.');
  }
}
async function getOrUpload(request: GitHubRequest, base: string, path: string, input: HandoffInput, defaultBranch: string, verify: Verify) {
  const ref = reservedBranch + input.id;
  const fileNames = artifactSet(input.files);
  let commit = await existingRef(request, base, ref);
  if (!commit) {
    const parent = validSha(object(object(await request(base + '/git/ref/heads/' + encodeURIComponent(defaultBranch))).object).sha);
    const tree = validSha(object(object(await request(base + '/git/commits/' + parent)).tree).sha);
    const items = [];
    for (const name of fileNames) {
      verify();
      const content = Buffer.from(input.files[name]!, 'utf8').toString('base64');
      const sha = validSha(object(await request(base + '/git/blobs', { content, encoding: 'base64' })).sha);
      if (sha !== blobId(input.files[name]!)) failure('GitHub 업로드 파일 지문을 확인하지 못했습니다.', 502);
      items.push({ path: path + '/' + name, mode: '100644', type: 'blob', sha });
    }
    verify();
    const treeSha = validSha(object(await request(base + '/git/trees', { base_tree: tree, tree: items })).sha);
    verify();
    const candidate = validSha(object(await request(base + '/git/commits', {
      message: 'Policy Canvas handoff ' + input.id, tree: treeSha, parents: [parent],
    })).sha);
    await inspectHandoffRepository(input.repository, request);
    verify();
    try {
      await request(base + '/git/refs', { ref: 'refs/heads/' + ref, sha: candidate });
      commit = candidate;
    } catch (error) {
      commit = await existingRef(request, base, ref);
      if (!commit) throw error;
    }
  }
  await verifyFiles(request, base, path, commit, input.files);
  return commit;
}

async function completedIssue(path: string, commit: string) {
  try {
    const receipt = object(JSON.parse(await readFile(path, 'utf8')));
    if (receipt.commit !== commit || !Number.isSafeInteger(receipt.number) || Number(receipt.number) < 1) {
      failure('이전에 전송한 이슈와 승인 커밋을 확인하지 못했습니다.');
    }
    return Number(receipt.number);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

async function reserveIssueAttempt(directory: string, id: string, commit: string) {
  const pattern = new RegExp('^' + id + '\\.([1-9]\\d*)\\.pending$');
  const attempts = (await readdir(directory)).flatMap(name => {
    const attempt = Number(pattern.exec(name)?.[1]);
    return Number.isSafeInteger(attempt) ? [attempt] : [];
  });
  const previous = Math.max(0, ...attempts);
  if (previous) {
    const pending = await stat(join(directory, id + '.' + previous + '.pending')).catch(error => {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    });
    const age = pending ? Date.now() - pending.mtimeMs : Infinity;
    if (age < retryDelayMs) failure('GitHub 응답을 기다리고 있습니다. 2분 뒤 기존 이슈 확인을 다시 시도해 주세요.');
  }
  const journal = join(directory, id + '.' + (previous + 1) + '.pending');
  try { await writeFile(journal, commit + '\n', { flag: 'wx', mode: 0o600 }); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') failure('같은 개발 요청을 확인하고 있습니다. 잠시 뒤 다시 시도해 주세요.');
    throw error;
  }
  return { journal, retrying: Boolean(previous) };
}

export async function publishHandoff(input: HandoffInput, stateDirectory: string, verify: Verify, request: GitHubRequest = gh) {
  if (!idPattern.test(input.id) || !artifactSet(input.files).every(name => typeof input.files[name] === 'string' && input.files[name] &&
        Buffer.byteLength(input.files[name]!) <= 24 * 1024 * 1024)) {
    failure('전달할 파일의 형식과 크기를 확인해 주세요.');
  }
  verify();
  const { repository, defaultBranch } = await inspectHandoffRepository(input.repository, request);
  const base = 'repos/' + repository;
  const path = '.policy-canvas/handoffs/' + input.id;
  const commit = await getOrUpload(request, base, path, input, defaultBranch, verify);
  const root = 'https://github.com/' + repository;
  const folderUrl = root + '/tree/' + commit + '/' + path;
  const marker = '<!-- policy-canvas-handoff:' + input.id + ':' + commit + ' -->';
  const receipt = (issue: Json) => {
    if (!Number.isSafeInteger(issue.number) || Number(issue.number) < 1) failure('GitHub 이슈 번호를 확인하지 못했습니다.', 502);
    return { number: Number(issue.number), url: root + '/issues/' + issue.number, commit, folderUrl };
  };
  const lookup = async () => {
    const pages = await request(base + '/issues?state=all&per_page=100', undefined, true);
    if (!Array.isArray(pages) || pages.some(page => !Array.isArray(page))) failure('GitHub 이슈 목록을 확인하지 못했습니다.', 502);
    return pages.flat().find(issue => issue && !issue.pull_request &&
      typeof issue.body === 'string' && issue.body.endsWith(marker));
  };
  const previous = await lookup();
  if (previous) return receipt(previous);
  await inspectHandoffRepository(repository, request);
  verify();
  const directory = join(stateDirectory, 'handoff-requests');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const completed = join(directory, input.id + '.completed');
  const finished = await completedIssue(completed, commit);
  if (finished) return receipt({ number: finished });
  const { journal, retrying } = await reserveIssueAttempt(directory, input.id, commit);
  const links = artifactSet(input.files).map(name => '- [' + name + '](' + root + '/blob/' + commit + '/' + path + '/' + name + ')');
  let started = false;
  try {
    verify();
    const concurrent = await completedIssue(completed, commit);
    const recovered = concurrent ? receipt({ number: concurrent }) : retrying ? await lookup() : undefined;
    if (recovered) {
      await unlink(journal);
      return receipt(recovered);
    }
    verify();
    started = true;
    const issue = receipt(object(await request(base + '/issues', { title: input.title,
      body: input.issueMarkdown + '\n\n## 전달 파일\n\n' + links.join('\n') + '\n\n' + marker })));
    // Keep the attempt if the successful receipt could not be persisted. Remote lookup recovers it on retry.
    await writeFile(completed, JSON.stringify({ number: issue.number, commit }) + '\n', { flag: 'wx', mode: 0o600 })
      .then(() => unlink(journal)).catch(() => {});
    return issue;
  } catch (error) {
    if (!started || (error instanceof HandoffError &&
      (error.status === 503 || [400, 401, 403, 404, 422, 429].includes(error.githubStatus ?? 0)))) {
      await unlink(journal);
    }
    throw error;
  }
}

export async function handoffOperation<T>(action: () => Promise<T>): Promise<T> {
  try { return await action(); }
  catch (error) {
    if (error instanceof HttpError) throw error;
    if (error instanceof Error && 'status' in error && typeof error.status === 'number') {
      reject(error.message, error.status);
    }
    reject('GitHub와 통신하지 못했습니다. 로컬 gh 로그인과 저장소 권한을 확인한 뒤 다시 시도해 주세요.', 502);
  }
}
