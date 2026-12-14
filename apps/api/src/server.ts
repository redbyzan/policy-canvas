import express, { type ErrorRequestHandler } from 'express';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { userInfo } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProjectHandler } from './project.js';
import { HttpError, json, respond } from './http.js';
import { defaultProjectId, loadProjects, type ProjectLocation } from './project-registry.js';
import { openProjectSettings } from './project-settings.js';
import { lockStateDirectory } from './state/lock.js';
import { snapshotKey } from './state/snapshots.js';
import { openSnapshots } from './state/sqlite.js';
import { codexHandoffQueue } from '../../../lib/codex.mjs';
import { readCliProof } from '../../../lib/policy-review-client.mjs';

const port = Number(process.env.POLICY_CANVAS_PORT || 18473);
const origin = 'http://127.0.0.1:' + port;
const localRoot = fileURLToPath(new URL('../../../.local/', import.meta.url));
const stateDirectory = resolve(process.env.POLICY_CANVAS_STATE || resolve(localRoot, 'state'));
const unlockState = lockStateDirectory(stateDirectory);
const { store, close: closeState } = openSnapshots(stateDirectory);
const projects = loadProjects(
  resolve(process.env.POLICY_CANVAS_PROJECTS || resolve(localRoot, 'projects.json')),
  resolve(process.env.POLICY_CANVAS_PROJECT || resolve(localRoot, 'project')),
  stateDirectory,
);
const settings = openProjectSettings(projects, stateDirectory,
  resolve(process.env.POLICY_CANVAS_SOURCES || resolve(localRoot, 'project-sources.json')), store);
const settingsKey = randomBytes(24).toString('hex');
const codexTarget = process.env.POLICY_CANVAS_CODEX_THREAD;
const handoffProjectId = projects[0]?.id;
const configuredDevelopmentKey = process.env.POLICY_CANVAS_CODEX_DEVELOPMENT_KEY ?? '';
const developmentKey = /^[a-f0-9]{64}$/.test(configuredDevelopmentKey) ? configuredDevelopmentKey : undefined;
// Local single-operator authority: whoever can read this 0600 file in the tracked state directory is the server's OS account.
const cliProofFile = process.env.POLICY_CANVAS_CLI_PROOF ? resolve(process.env.POLICY_CANVAS_CLI_PROOF) : undefined;
function cliAuthority(message: string, mac: string): string | undefined {
  if (!cliProofFile || dirname(cliProofFile) !== stateDirectory || !/^[a-f0-9]{64}$/.test(mac)) return undefined;
  try {
    const proof = readCliProof(cliProofFile);
    const expected = createHmac('sha256', Buffer.from(proof, 'hex')).update(message).digest();
    return timingSafeEqual(expected, Buffer.from(mac, 'hex')) ? userInfo().username : undefined;
  } catch { return undefined; }
}
const handlers = new Map<string, ReturnType<typeof instantiate>>();
function instantiate(location: ProjectLocation, strictBuild = false) {
  const generation: symbol = Symbol();
  const runtime = createProjectHandler(location, settings.list, origin,
    (): boolean => handlers.get(location.id)?.generation === generation,
    store, snapshotKey(stateDirectory, resolve(location.stateDirectory, 'workspace.json')), strictBuild,
    developmentKey, cliAuthority, location.id === handoffProjectId ? codexTarget : undefined);
  return { generation, ...runtime };
}
for (const { id } of settings.list()) handlers.set(id, instantiate(settings.location(settings.settings(id))));

function settingsView(id: string) {
  return { project: settings.details(id, handlers.get(id)?.commit ?? null), ...settings.options(id),
    approvals: handlers.get(id)?.approvals() ?? [], revision: settings.revision(), requestKey: settingsKey };
}

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (req.headers.host !== '127.0.0.1:' + port) return respond(res, 421, { error: '로컬 시범 주소를 사용해 주세요.' });
  next();
});
app.use(async (req, res) => {
  const url = new URL(req.originalUrl, origin);
  const path = url.pathname;
  const projectSettings = /^\/api\/projects\/([a-z0-9-]{1,64})\/settings$/.exec(path)?.[1];
  if (path === '/api/projects' || projectSettings) {
    if (req.method === 'GET') {
      return respond(res, 200, projectSettings ? settingsView(projectSettings) : {
        projects: settings.list().map(({ id }) => settings.details(id, handlers.get(id)?.commit ?? null)),
        revision: settings.revision(), requestKey: settingsKey,
      });
    }
    if (req.method !== 'POST') throw new HttpError(404, '요청한 동작을 찾지 못했습니다.');
    if (req.headers.origin !== origin || req.headers['x-policy-session'] !== settingsKey) {
      throw new HttpError(403, '이 브라우저의 프로젝트 설정 세션을 확인해 주세요.');
    }
    const body = await json(req);
    if (body.revision !== settings.revision()) throw new HttpError(409, '프로젝트 설정이 바뀌었습니다. 화면을 새로 열어 주세요.');
    if (!projectSettings) {
      const record = settings.prepareRegistration(body.name);
      const runtime = instantiate(settings.location(record));
      settings.save(record);
      handlers.set(record.id, runtime);
      return respond(res, 201, settingsView(record.id));
    }
    const record = settings.prepareChange(projectSettings, body.field, body.value);
    let runtime;
    if (handlers.get(projectSettings)?.isBusy() && ['build', 'design', 'repository'].includes(String(body.field))) {
      throw new HttpError(409, '작업이 끝난 뒤 프로젝트 연결을 바꿔 주세요.');
    }
    if (body.field === 'build' || body.field === 'design') {
      runtime = instantiate(settings.location(record), body.field === 'build');
    }
    settings.save(record);
    if (runtime) handlers.set(projectSettings, runtime);
    return respond(res, 200, settingsView(projectSettings));
  }
  const scoped = /^\/p\/([a-z0-9-]{1,64})(?=\/|$)/.exec(url.pathname);
  const id = scoped?.[1] ?? projects[0]?.id ?? defaultProjectId;
  const prefix = scoped?.[0] ?? '';
  const handle = handlers.get(id);
  if (!handle) return respond(res, 404, { error: '연결된 프로젝트를 찾지 못했습니다.' });
  if (prefix) url.pathname = url.pathname.slice(prefix.length) || '/';
  return handle.handle(req, res, url, prefix);
});

const handleError: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
  const code = error instanceof Error && 'code' in error ? error.code : undefined;
  if (!(error instanceof HttpError)) {
    console.error((error instanceof Error ? error.name : 'Error') + ' ' + (code ?? 'operation'));
  }
  if (res.headersSent) {
    res.end();
    return;
  }
  const status = error instanceof Error && 'status' in error && typeof error.status === 'number' ? error.status : 502;
  respond(res, status, {
    error: error instanceof HttpError || (error instanceof Error && error.constructor === Error && !code)
      ? error.message : '작업을 완료하지 못했습니다. 로컬 서비스를 확인해 주세요.',
  });
};
app.use(handleError);
app.listen(port, '127.0.0.1', error => {
  if (!error) {
    console.log('정책 캔버스 ' + origin);
    return;
  }
  console.error(('code' in error && error.code === 'EADDRINUSE')
    ? '포트 ' + port + '이 사용 중입니다. policy-canvas dev --port <사용 가능한 포트>로 다시 실행해 주세요.'
    : error.message);
  closeState();
  unlockState();
  process.exitCode = 1;
});

if (codexTarget && developmentKey && handoffProjectId) {
  let queue: Awaited<ReturnType<typeof codexHandoffQueue>> | undefined;
  let delivering = false;
  let warned = false;
  const timer = setInterval(async () => {
    if (delivering) return;
    delivering = true;
    try {
      if (!queue) {
        queue = await codexHandoffQueue({ cwd: process.cwd(), threadId: codexTarget, origin, remote: process.env.POLICY_CANVAS_CODEX_REMOTE });
        console.log('Codex 개발 요청 알림을 이 세션에 연결했습니다.');
      }
      await handlers.get(handoffProjectId)?.notifyDevelopmentRequests(queue);
      warned = false;
    } catch (error) {
      if (!warned) console.error(error instanceof HttpError ? error.message : 'Codex 세션에 알리지 못했습니다. 연결을 다시 시도합니다.');
      warned = true;
    } finally { delivering = false; }
  }, 3000);
  timer.unref();
}
