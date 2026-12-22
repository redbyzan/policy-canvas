// Parts of the Codex App Server configuration and permission checks were
// adapted from IeumOffice for Policy Canvas. See third-party/NOTICE.md.
import { spawn, execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { delimiter, dirname, isAbsolute, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { approvedDevelopmentRequestMessage, developmentRequestMessage } from '../public/development-request-message.mjs';

const execute = promisify(execFile);
const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !/^(OPENAI_|AZURE_OPENAI_|CODEX_API_KEY$|GH_|GITHUB_|POLICY_CANVAS_CODEX_DEVELOPMENT_KEY$)/i.test(key) ||
  key === 'OPENAI_CA_CERTIFICATE'));
async function locate(cwd, requireQueue = false) {
  const home = homedir();
  const candidates = [...(process.env.PATH || '').split(delimiter)
    .filter(dir => isAbsolute(dir) && !dir.endsWith('/node_modules/.bin')).map(dir => join(dir, 'codex')),
    join(dirname(process.execPath), 'codex'),
    join(home, '.local/bin/codex'), '/opt/homebrew/bin/codex', '/usr/local/bin/codex',
    '/Applications/Codex.app/Contents/Resources/codex',
    '/Applications/ChatGPT.app/Contents/Resources/codex',
    '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'];
  const builds = await Promise.all([...new Set(candidates)].map(async file => {
    try {
      await access(file, constants.X_OK);
      const { stdout } = await execute(file, ['--version'], { cwd, env: environment, timeout: 4000 });
      const version = stdout.trim();
      const parts = /^(?:codex-cli\s+)?(\d+)\.(\d+)\.(\d+)/.exec(version);
      if (!parts) return null;
      let queueResume = false;
      if (requireQueue) {
        const help = await execute(file, ['queue', '--help'], { cwd, env: environment, timeout: 4000 });
        if (!help.stdout.includes('--thread') || !help.stdout.includes('--message')) return null;
        queueResume = help.stdout.includes('--resume');
      }
      return { file, version, queueResume, rank: parts.slice(1).map(Number) };
    } catch { return null; }
  }));
  return builds.filter(Boolean).sort((a, b) => b.rank[0] - a.rank[0] || b.rank[1] - a.rank[1] || b.rank[2] - a.rank[2])[0];
}

export async function codexHandoffQueue({ cwd, threadId, remote, origin }) {
  const build = await locate(cwd, true);
  if (!build) throw new Error('개발 요청 알림을 받으려면 queue 명령을 지원하는 Codex CLI 또는 앱을 설치해 주세요.');
  const cli = fileURLToPath(new URL('../scripts/policy-canvas.mjs', import.meta.url));
  return async notice => {
    const message = 'approvedVersion' in notice
      ? approvedDevelopmentRequestMessage({ ...notice, origin, cwd, cli, node: process.execPath })
      : developmentRequestMessage({ ...notice, notice: true, origin });
    await execute(build.file, ['queue', ...(remote ? ['--remote', remote] : []), ...(build.queueResume ? ['--resume'] : []),
      '--thread', threadId, '--message', message],
      { cwd, env: environment, timeout: 10_000 });
  };
}

const features = { hooks: false, plugins: false, apps: false, memories: false, image_generation: false };
const permissions = 'policy-canvas';
const appServerArgs = ['app-server', '--listen', 'stdio://',
  ...Object.keys(features).flatMap(name => ['-c', 'features.' + name + '=false']),
  '-c', 'notify=[]', '-c', 'history.persistence="none"', '-c', 'model_provider="openai"',
  '-c', 'openai_base_url=""', '-c', 'skills.include_instructions=false', '-c', 'web_search="disabled"'];

async function withServer(file, cwd, timeout, operation, signal) {
  signal?.throwIfAborted();
  const child = spawn(file, appServerArgs, {
    cwd, env: environment, stdio: ['pipe', 'pipe', 'ignore'],
  });
  const lines = createInterface({ input: child.stdout });
  const pending = new Map();
  let requestId = 0;
  let onEvent;
  let onStop;
  const failPending = reason => {
    for (const { reject } of pending.values()) reject(reason ?? new Error('Codex 상태 확인이 종료됐습니다.'));
    pending.clear();
    onStop?.(reason ?? new Error('Codex 응답 연결이 종료됐습니다.'));
  };
  const disconnected = () => failPending();
  const abort = () => {
    failPending(signal.reason);
    child.kill();
  };
  child.on('error', disconnected);
  child.stdin.on('error', disconnected);
  child.on('close', disconnected);
  signal?.addEventListener('abort', abort, { once: true });
  lines.on('line', line => {
    let data;
    try { data = JSON.parse(line); } catch { return; }
    if (data.method && data.id !== undefined) {
      child.stdin.write(JSON.stringify({ id: data.id, error: { code: -32601, message: 'Unavailable in Policy Canvas' } }) + '\n');
      return;
    }
    if (data.method) return onEvent?.(data);
    const request = pending.get(data.id);
    if (request) {
      pending.delete(data.id);
      if (data.error) request.reject(new Error('Codex 조회에 실패했습니다.'));
      else request.resolve(data.result);
    }
  });
  const send = (method, params) => {
    signal?.throwIfAborted();
    const id = ++requestId;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      child.stdin.write(JSON.stringify({ id, method, params }) + '\n');
    });
  };
  const deadline = setTimeout(() => { failPending(); child.kill('SIGKILL'); }, timeout);
  try {
    await send('initialize', { clientInfo: { name: 'policy_canvas', title: 'Policy Canvas', version: '0.1.0' } });
    child.stdin.write('{"method":"initialized"}\n');
    return await operation(send, (eventListener, stopListener) => {
      onEvent = eventListener;
      onStop = stopListener;
    });
  } finally {
    signal?.removeEventListener('abort', abort);
    clearTimeout(deadline);
    lines.close();
    child.stdin.end();
    const stop = setTimeout(() => child.kill('SIGKILL'), 250);
    stop.unref();
    child.once('close', () => clearTimeout(stop));
  }
}

async function codexCatalog(file, cwd) {
  return withServer(file, cwd, 25_000, async send => {
    const account = await send('account/read', { refreshToken: false });
    if (!account?.account) return { status: 'signed-out', models: [] };
    if (account.account.type !== 'chatgpt') return { status: 'unsupported-account', models: [] };
    const models = new Map();
    let cursor = null;
    for (let page = 0; page < 8; page++) {
      const response = await send('model/list', { cursor, limit: 100, includeHidden: false });
      for (const row of response?.data ?? []) {
        if (!row?.hidden && typeof row.model === 'string' && /^[A-Za-z0-9._-]{1,100}$/.test(row.model)) {
          const supported = Array.isArray(row.supportedReasoningEfforts) ? row.supportedReasoningEfforts : [];
          const reasoningEfforts = [...new Set(supported.map(item => item?.reasoningEffort)
            .filter(value => typeof value === 'string' && /^[a-z][a-z0-9_-]{0,31}$/.test(value)))];
          models.set(row.model, {
            id: row.model, label: row.displayName || row.model, default: row.isDefault === true,
            reasoningEfforts,
            defaultReasoningEffort: reasoningEfforts.includes(row.defaultReasoningEffort) ? row.defaultReasoningEffort : null,
          });
        }
      }
      cursor = response?.nextCursor;
      if (!cursor) break;
    }
    const listed = [...models.values()];
    return { status: listed.length ? 'ready' : 'empty', models: listed };
  });
}

async function policyTurn(file, cwd, model, input, schema, instructions, signal, context, effort) {
  return withServer(file, cwd, 150_000, async (send, subscribe) => {
    const account = await send('account/read', { refreshToken: false });
    if (account?.account?.type !== 'chatgpt') throw new Error('Codex 구독 로그인을 다시 확인해 주세요.');
    const settings = await send('config/read', { includeLayers: false, cwd });
    if (!settings?.config) throw new Error('Codex 실행 설정을 확인하지 못했습니다.');
    const mcp = Object.fromEntries(Object.keys(settings.config.mcp_servers ?? {}).map(name => [name, { enabled: false }]));
    // The scoped context server carries its per-request bearer only in this thread's config, never in model input.
    if (context) mcp[context.server] = { url: context.url, http_headers: context.headers, enabled: true, required: true,
      enabled_tools: context.tools, default_tools_approval_mode: 'auto' };
    const unavailable = '이 Codex에서 정책 근거 조회 도구를 확인하지 못했습니다. Codex를 업데이트한 뒤 다시 시도해 주세요.';
    const exact = item => Object.keys(item.tools ?? {}).sort().join() === [...context.tools].sort().join();
    const thread = {
      model, modelProvider: 'openai', cwd, approvalPolicy: 'never', ephemeral: true,
      serviceName: 'policy_canvas',
      baseInstructions: instructions,
      config: {
        default_permissions: permissions,
        permissions: { [permissions]: { filesystem: { ':minimal': 'read', [cwd]: 'read' } } },
        mcp_servers: mcp, features,
      },
    };
    let started;
    try { started = await send('thread/start', thread); }
    catch (error) {
      if (!context || signal?.aborted) throw error;
      throw new Error(unavailable);
    }
    const threadId = started?.thread?.id;
    if (!threadId || started.activePermissionProfile?.id !== permissions) {
      throw new Error('Codex가 격리 실행 권한을 확인하지 못했습니다. Codex를 업데이트해 주세요.');
    }
    let cursor = null;
    let scoped = false;
    for (let page = 0; page < 8; page++) {
      const servers = await send('mcpServerStatus/list', { threadId, detail: 'toolsAndAuthOnly', cursor, limit: 100 });
      if (!Array.isArray(servers?.data)) throw new Error(unavailable);
      const own = item => context && item?.name === context.server;
      if (servers.data.some(own)) scoped = true;
      if (servers.data.some(item => own(item) && !exact(item))) throw new Error(unavailable);
      if (servers.data.filter(item => !own(item)).some(item => !item ||
        (typeof item.runtimeStatus === 'string' && item.runtimeStatus !== 'disabled') || Object.keys(item.tools ?? {}).length)) {
        throw new Error('이 실행에서 Codex 도구를 격리하지 못했습니다.');
      }
      cursor = servers.nextCursor || null;
      if (!cursor) break;
    }
    if (cursor) throw new Error('Codex 도구 상태를 모두 확인하지 못했습니다.');
    if (context && !scoped) throw new Error(unavailable);
    const completion = new Promise((resolve, reject) => {
      let final = '';
      subscribe(({ method, params }) => {
        if (params?.threadId !== threadId) return;
        const item = params.item;
        const scopedCall = item?.type === 'mcpToolCall' && context && item.server === context.server && context.tools.includes(item.tool);
        if (method === 'item/started' && item && !scopedCall && !['agentMessage', 'userMessage', 'reasoning', 'plan'].includes(item.type)) {
          reject(new Error('Codex가 캔버스 요청 중 도구 호출을 시도했습니다.'));
        }
        if (method === 'item/completed' && item?.type === 'agentMessage' && typeof item.text === 'string') final = item.text;
        if (method !== 'turn/completed') return;
        if (params.turn?.status !== 'completed') return reject(new Error('Codex가 정책 답변을 완료하지 못했습니다.'));
        resolve(final || params.turn.items?.findLast(entry => entry.type === 'agentMessage')?.text || '');
      }, reject);
      void send('turn/start', { threadId, input, outputSchema: schema, effort }).catch(reject);
    });
    const text = await completion;
    try { return JSON.parse(text); }
    catch { throw new Error('Codex가 캔버스 답변 형식을 반환하지 못했습니다.'); }
  }, signal);
}

export function createCodexConnector() {
  let cached;
  let expires = 0;
  let inFlight;
  let executable;
  async function detect(force = false) {
    if (!force && cached && Date.now() < expires) return cached;
    if (inFlight) return inFlight;
    inFlight = (async () => {
      const cwd = await mkdtemp(join(tmpdir(), 'policy-catalog-'));
      try {
        const build = await locate(cwd);
        if (!build) return { status: 'not-installed', models: [] };
        executable = build.file;
        return { ...await codexCatalog(executable, cwd), version: build.version };
      } catch {
        return { status: 'unavailable', models: [] };
      } finally {
        await rm(cwd, { recursive: true, force: true });
      }
    })();
    try {
      cached = await inFlight;
      expires = Date.now() + (cached.status === 'ready' ? 5 * 60_000 : 5_000);
      return cached;
    } finally { inFlight = undefined; }
  }

  return {
    detect,
    turn(cwd, model, input, schema, instructions, signal, context, effort) {
      return policyTurn(executable, cwd, model, input, schema, instructions, signal, context, effort);
    },
  };
}
