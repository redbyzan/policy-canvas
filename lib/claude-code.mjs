import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { delimiter, extname, isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';

const execute = promisify(execFile);
export const claudeModelPrefix = 'claude-code:';
const models = ['Sonnet', 'Opus', 'Haiku'].map(label => ({
  id: claudeModelPrefix + label.toLowerCase(), label, provider: 'claude-code',
  default: label === 'Sonnet', reasoningEfforts: [], defaultReasoningEffort: null,
}));
const imageTypes = new Map([['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'], ['.webp', 'image/webp']]);
// Reuse the CLI's existing login. Keep other API keys, provider overrides, and inherited agent settings out of the child.
const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  /^(PATH|HOME|USER|LOGNAME|TMPDIR|LANG|LC_[A-Z_]+|CLAUDE_CONFIG_DIR|SystemRoot|USERPROFILE|APPDATA|LOCALAPPDATA)$/.test(key)));

async function locate() {
  const filename = process.platform === 'win32' ? 'claude.exe' : 'claude';
  const candidates = [
    ...(process.env.PATH ?? '').split(delimiter).filter(dir => isAbsolute(dir) && !dir.endsWith('/node_modules/.bin')),
    join(homedir(), '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin',
  ];
  for (const dir of new Set(candidates)) {
    const file = join(dir, filename);
    try { await access(file, constants.X_OK); return file; }
    catch { /* Look in the next installation directory. */ }
  }
}

async function catalog(file, cwd) {
  const options = { cwd, env: environment, timeout: 5000, killSignal: 'SIGKILL', maxBuffer: 256_000 };
  const { stdout: version } = await execute(file, ['--version'], options);
  const parts = /^(\d+)\.(\d+)\.(\d+)/.exec(version)?.slice(1).map(Number);
  if (!parts) return { status: 'unavailable', models: [] };
  const [major, minor, patch] = parts;
  // Restricted mode is required to keep the user's project and CLI tool settings out of Canvas turns.
  if (major < 2 || (major === 2 && (minor < 1 || (minor === 1 && patch < 248)))) {
    return { status: 'update-required', models: [] };
  }
  const stdout = await execute(file, ['auth', 'status', '--json'], options).then(
    result => result.stdout,
    error => { if (error.code !== 1) throw error; return error.stdout; },
  );
  const login = JSON.parse(stdout);
  if (login.loggedIn !== true) return { status: 'signed-out', models: [] };
  if (login.authMethod !== 'claude.ai') return { status: 'unsupported-account', models: [] };
  return { status: 'ready', models };
}

async function claudeTurn(file, cwd, model, input, schema, instructions, signal, context) {
  const mcpServers = context ? { [context.server]: { type: 'http', url: context.url, headers: context.headers } } : {};
  const tools = context?.tools.map(tool => 'mcp__' + context.server + '__' + tool) ?? [];
  const config = join(cwd, 'canvas-mcp.json');
  await writeFile(config, JSON.stringify({ mcpServers }), { mode: 0o600, signal });
  const content = await Promise.all(input.map(async item => {
    if (item.type === 'text') return { type: 'text', text: item.text };
    const mediaType = imageTypes.get(extname(item.path).toLowerCase());
    if (!mediaType) throw new Error('Claude Code에서 지원하는 이미지 형식을 첨부해 주세요.');
    const bytes = await readFile(item.path, { signal });
    return { type: 'image', source: { type: 'base64', media_type: mediaType, data: bytes.toString('base64') } };
  }));
  signal?.throwIfAborted();
  const run = execute(file, [
    '--print', '--restricted', '--no-session-persistence', '--no-chrome', '--disable-slash-commands',
    '--settings', '{"disableAllHooks":true}', '--permission-mode', 'dontAsk',
    '--tools', '', '--strict-mcp-config', '--mcp-config', config, ...(tools.length ? ['--allowedTools', ...tools] : []),
    '--model', model.slice(claudeModelPrefix.length), '--input-format', 'stream-json',
    '--output-format', 'stream-json', '--verbose', '--system-prompt', instructions, '--json-schema', JSON.stringify(schema),
  ], { cwd, env: environment, signal, timeout: 150_000, killSignal: 'SIGKILL', maxBuffer: 12 * 2 ** 20 });
  // An early CLI exit may close stdin before it consumes the one user message.
  run.child.stdin.on('error', () => {});
  run.child.stdin.end(JSON.stringify({ type: 'user', message: { role: 'user', content } }) + '\n');
  let events;
  try {
    const { stdout } = await run;
    events = stdout.trim().split('\n').map(line => JSON.parse(line));
  } catch {
    signal?.throwIfAborted();
    throw new Error('Claude Code가 요청을 완료하지 못했습니다. 로그인과 선택한 모델을 확인해 주세요.');
  }
  const reply = events.findLast(item => item.type === 'result');
  if (reply?.subtype !== 'success' || reply.is_error || !reply.structured_output ||
      typeof reply.structured_output !== 'object' || Array.isArray(reply.structured_output)) {
    throw new Error('Claude Code가 캔버스 답변 형식을 반환하지 못했습니다.');
  }
  return reply.structured_output;
}

export function createClaudeConnector() {
  let cached;
  let expires = 0;
  let inFlight;
  let executable;
  async function detect(force = false) {
    if (!force && cached && Date.now() < expires) return cached;
    if (inFlight) return inFlight;
    inFlight = (async () => {
      const cwd = await mkdtemp(join(tmpdir(), 'policy-claude-catalog-'));
      try {
        executable = await locate();
        return executable ? await catalog(executable, cwd) : { status: 'not-installed', models: [] };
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
  return { detect, turn: (...args) => claudeTurn(executable, ...args) };
}
