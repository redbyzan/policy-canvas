import { test } from 'node:test';
import { once } from 'node:events';
import { createServer } from 'node:net';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { join, resolve } from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { approveCommand, renderReview, signCliApproval, terminalText } from '../lib/policy-review-client.mjs';

const cli = resolve(fileURLToPath(new URL('..', import.meta.url)), 'scripts/policy-canvas.mjs');
const png = (() => { const b = Buffer.alloc(40); Buffer.from('89504e470d0a1a0a', 'hex').copy(b); b.writeUInt32BE(13, 8); b.write('IHDR', 12); b.writeUInt32BE(320, 16); b.writeUInt32BE(200, 20); return b; })();
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const hasPython = spawnSync('python3', ['-I', '-c', 'import pty'], { encoding: 'utf8' }).status === 0;

// Portable pseudo-terminal: python's stdlib pty runs the real CLI behind a TTY and types `answer` at the prompt.
const PTY = `
import json, os, pty, select, sys, time
spec = json.loads(sys.argv[1])
pid, fd = pty.fork()
if pid == 0:
    os.chdir(spec['cwd'])
    os.execv(spec['node'], [spec['node']] + spec['argv'])
out = b''; sent = False; deadline = time.time() + 20
while time.time() < deadline:
    ready, _, _ = select.select([fd], [], [], 0.2)
    if ready:
        try: chunk = os.read(fd, 4096)
        except OSError: break
        if not chunk: break
        out += chunk
    if not sent and 'cancel-marker'.encode() in out:
        os.write(fd, (spec['answer'] + '\\n').encode() if spec['answer'] is not None else b'\\x04')
        sent = True
_, status = os.waitpid(pid, 0)
print(json.dumps({'status': os.waitstatus_to_exitcode(status), 'output': out.decode('utf8', 'replace')}))
`;
const pty = (root, argv, answer) => {
  const result = spawnSync('python3', ['-I', '-c', PTY.replace('cancel-marker', '를 입력하세요'), JSON.stringify({ cwd: root, node: process.execPath, argv: [cli, ...argv], answer })],
    { encoding: 'utf8', timeout: 30_000 });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
};
const run = (root, args) => spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8', input: '' });

async function boot(t) {
  const root = mkdtempSync(join(tmpdir(), 'pc-cli-approval-'));
  for (const dir of ['captures', 'src']) mkdirSync(join(root, dir));
  writeFileSync(join(root, 'captures/a.png'), png);
  writeFileSync(join(root, 'src/a.tsx'), 'export {}\n');
  const frame = (id, title) => ({ id, title, kind: 'product', notes: title, sources: ['src/a.tsx'], capture: { file: 'captures/a.png', sha256: sha(png) } });
  writeFileSync(join(root, 'manifest.json'), JSON.stringify({
    version: 1, project: { id: 'acme-web', name: 'Acme', commit: 'a'.repeat(40) }, frames: [frame('login', '로그인'), frame('home', '홈')],
    policies: [], proposals: [], coverage: { standards: [], unobserved: [] },
  }));
  assert.equal(run(root, ['onboard', '--manifest', 'manifest.json']).status, 0);
  const probe = createServer();
  await once(probe.listen(0, '127.0.0.1'), 'listening');
  const { port } = probe.address();
  await new Promise(done => probe.close(done));
  const configPath = join(root, '.policy-canvas/config.json');
  writeFileSync(configPath, JSON.stringify({ ...JSON.parse(readFileSync(configPath, 'utf8')), port }));
  const dev = spawn(process.execPath, [cli, 'dev'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  const exit = once(dev, 'exit');
  t.after(async () => { dev.kill('SIGTERM'); await exit; rmSync(root, { recursive: true, force: true }); });
  await Promise.race([once(dev.stdout, 'data'), exit.then(() => { throw new Error('dev exited'); })]);
  const origin = 'http://127.0.0.1:' + port;
  const api = origin + '/p/acme-web/api/';
  const get = async endpoint => (await fetch(api + endpoint)).json();
  async function post(endpoint, fields) {
    const { requestKey, state } = await get('workspace');
    return fetch(api + endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, 'X-Policy-Session': requestKey },
      body: JSON.stringify({ revision: state.revision, ...fields }) });
  }
  const draft = async (frameId, scenario) => (await (await post('draft', { frameId, input: { title: '검수 ' + scenario, scenario, given: '화면이 열려 있다',
    when: '사용자가 확인한다', then: '결과를 표시한다' } })).json()).screens[frameId].draft.digest;
  const review = frameId => get('agent-review?screen=' + frameId);
  const proofFile = join(root, '.policy-canvas/state/cli-approval.key');
  const direct = async (screenId, digest, revision, overrides = {}) => {
    const fields = { origin, projectId: 'acme-web', screenId, digest, revision, at: Date.now(), ...overrides };
    const response = await fetch(api + 'cli-approval', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ screenId, digest, revision, at: fields.at, proof: signCliApproval(readFileSync(proofFile, 'utf8').trim(), fields) }) });
    return { status: response.status, body: await response.json() };
  };
  return { root, origin, get, post, draft, review, direct, proofFile, args: (digest, revision, extra = []) =>
    ['approve', '--project', 'acme-web', '--screen', 'login', '--digest', digest, '--revision', String(revision), ...extra] };
}

test('terminal approval: shows the draft, needs typed confirmation, records a server-owned audit, and reads back everywhere', { timeout: 60_000, skip: !hasPython }, async t => {
  const env = await boot(t);
  const digest = await env.draft('login', '로그인한다');
  const before = await env.review('login');
  assert.equal(before.review.status, 'pending');

  const shown = run(env.root, ['review', '--project', 'acme-web', '--screen', 'login']);
  assert.equal(shown.status, 0, shown.stderr);
  assert.match(shown.stdout, new RegExp('지문: ' + digest));
  assert.match(shown.stdout, new RegExp('리비전: ' + before.revision));
  assert.match(shown.stdout, /Gherkin 원문/);
  assert.doesNotMatch(shown.stdout, /원문이 표시된 지문과 일치하지 않습니다/);
  assert.doesNotMatch(shown.stdout + shown.stderr, new RegExp(readFileSync(env.proofFile, 'utf8').trim()));

  const typed = 'approve ' + digest.slice(0, 8);
  const done = pty(env.root, env.args(digest, before.revision), typed);
  assert.equal(done.status, 0, done.output);
  assert.match(done.output, /승인을 기록했습니다/);
  assert.match(done.output, new RegExp(userInfo().username));

  const after = await env.review('login');
  assert.equal(after.review.status, 'approved');
  assert.equal(after.review.approval.channel, 'cli');
  assert.equal(after.review.approval.actor, 'os:' + userInfo().username);
  const settings = await (await fetch(env.origin + '/api/projects/acme-web/settings')).json();
  const record = settings.approvals.find(item => item.digest === digest);
  assert.deepEqual([record.channel, record.actor, record.at], ['cli', after.review.approval.actor, after.review.approvedAt]);
  assert.equal(run(env.root, ['review-status', '--project', 'acme-web', '--screen', 'login', '--digest', digest]).status, 0);

  // MCP readback parity: the same record satisfies the existing status tool.
  const client = new Client({ name: 'test', version: '1' }, { capabilities: {} });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [cli, 'mcp', '--url', env.origin], cwd: env.root }));
  try {
    const status = await client.callTool({ name: 'policy_canvas_review_status', arguments: { projectId: 'acme-web', screenId: 'login', digest } });
    assert.equal(status.structuredContent.approved, true);
    assert.equal(status.structuredContent.approvedAt, after.review.approvedAt);
  } finally { await client.close(); }

  // Duplicate: idempotent, same actor/timestamp, no new history.
  const again = pty(env.root, env.args(digest, before.revision), typed);
  assert.equal(again.status, 0);
  assert.match(again.output, /이미 승인/);
  assert.equal((await env.direct('login', digest, before.revision)).body.created, false);
  assert.deepEqual((await env.review('login')).review.approval, after.review.approval);
  assert.equal((await (await fetch(env.origin + '/api/projects/acme-web/settings')).json()).approvals.filter(item => item.digest === digest).length, 1);

  // A new draft keeps the prior CLI approval as previous history with its audit details.
  const next = await env.draft('login', '다시 로그인한다');
  const changed = await env.review('login');
  assert.notEqual(next, digest);
  assert.equal(changed.review.status, 'pending');
  assert.deepEqual([changed.previousApproval.digest, changed.previousApproval.channel], [digest, 'cli']);

  // Returning to the exact approved version uses the original record and leaves one history entry.
  assert.equal(await env.draft('login', '로그인한다'), digest);
  const restored = await env.review('login');
  assert.equal(restored.review.status, 'pending');
  const restoredApproval = pty(env.root, env.args(digest, restored.revision), typed);
  assert.equal(restoredApproval.status, 0, restoredApproval.output);
  assert.deepEqual((await env.review('login')).review.approval, after.review.approval);
  assert.equal((await (await fetch(env.origin + '/api/projects/acme-web/settings')).json()).approvals.filter(item => item.digest === digest).length, 1);
});

test('terminal approval never records without explicit confirmation, a matching digest and revision, or valid authority', { timeout: 90_000, skip: !hasPython }, async t => {
  const env = await boot(t);
  const digest = await env.draft('login', '로그인한다');
  const { revision } = await env.review('login');
  const unchanged = async () => assert.equal((await env.review('login')).review.status, 'pending');

  assert.equal(run(env.root, env.args(digest, revision)).status, 1); // stdin is not a terminal
  assert.match(run(env.root, env.args(digest, revision)).stdout, /비대화형/);
  for (const answer of ['', 'y', 'yes', 'approve', 'approve ' + digest.slice(0, 7), null]) {
    const result = pty(env.root, env.args(digest, revision), answer);
    assert.equal(result.status, 1, JSON.stringify(answer));
    assert.match(result.output, /기록하지 않았습니다/);
  }
  assert.notEqual(run(env.root, env.args(digest, revision, ['--yes', 'true'])).status, 0); // no automatic yes flag
  await unchanged();

  const wrongDigest = run(env.root, env.args('0'.repeat(64), revision));
  assert.equal(wrongDigest.status, 1);
  assert.doesNotMatch(wrongDigest.stdout, /입력하세요/);
  const wrongRevision = run(env.root, env.args(digest, revision + 1));
  assert.equal(wrongRevision.status, 1);
  assert.match(wrongRevision.stdout, /리비전이 다릅니다/);
  assert.notEqual(run(env.root, ['approve', '--project', 'acme-web', '--screen', 'login', '--digest', digest]).status, 0);
  await unchanged();

  // Server-side authority and race checks.
  const proof = readFileSync(env.proofFile, 'utf8').trim();
  const forged = await fetch(env.origin + '/p/acme-web/api/cli-approval', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ screenId: 'login', digest, revision, at: Date.now(), proof: '0'.repeat(64), channel: 'cli', actor: 'someone' }) });
  assert.equal(forged.status, 403);
  assert.equal((await env.direct('login', digest, revision, { at: Date.now() - 120_000 })).status, 403); // expired
  assert.equal((await env.direct('login', digest, revision, { origin: 'http://127.0.0.1:1' })).status, 403); // signed for another origin
  const session = await fetch(env.origin + '/p/acme-web/api/workspace');
  const browserKey = (await session.json()).requestKey;
  assert.equal((await fetch(env.origin + '/p/acme-web/api/cli-approval', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: env.origin, 'X-Policy-Session': browserKey },
    body: JSON.stringify({ screenId: 'login', digest, revision, at: Date.now(), proof: browserKey.padEnd(64, '0') }) })).status, 403); // a browser session is not CLI authority
  await unchanged();

  chmodSync(env.proofFile, 0o644);
  const loose = run(env.root, ['approve', ...env.args(digest, revision).slice(1)]);
  assert.equal(loose.status, 1);
  assert.match(loose.stderr, /0600/);
  assert.equal((await env.direct('login', digest, revision)).status, 403); // server also rejects a loosened proof
  chmodSync(env.proofFile, 0o600);
  await unchanged();

  // Another workspace change after review: stale revision never persists; a changed draft likewise.
  await env.draft('home', '홈을 연다');
  const stale = await env.direct('login', digest, revision);
  assert.equal(stale.status, 409);
  await unchanged();
  const fresh = await env.review('login');
  assert.ok(fresh.revision > revision);
  await env.draft('login', '바뀐 정책');
  assert.equal((await env.direct('login', digest, (await env.review('login')).revision)).status, 409);
  assert.equal((await env.review('login')).review.status, 'pending');
  assert.ok(proof.length === 64);
});

test('approval changed after confirmation is rejected with a retry message (controlled terminal, real server)', { timeout: 30_000 }, async t => {
  const env = await boot(t);
  const digest = await env.draft('login', '로그인한다');
  const { revision } = await env.review('login');
  const input = new PassThrough();
  const output = new PassThrough();
  let text = '';
  output.on('data', chunk => {
    text += chunk;
    if (text.includes('입력하세요') && !input.writableEnded) {
      // The policy workspace changes while the person is still reading the prompt.
      env.draft('home', '확인하는 동안 바뀜').then(() => input.end('approve ' + digest.slice(0, 8) + '\n'));
    }
  });
  const code = await approveCommand({ origin: env.origin, projectId: 'acme-web', screenId: 'login', digest, revision,
    proof: readFileSync(env.proofFile, 'utf8').trim(), input, output, interactive: true });
  assert.equal(code, 1);
  assert.match(text, /확인하는 동안 정책이 바뀌었습니다.*다시 실행/);
  assert.equal((await env.review('login')).review.status, 'pending');
});

test('untrusted text is made visible for the terminal without changing the stored Gherkin', () => {
  const source = '기능: x\r\n# \u001b[2J\u001b]0;pwn\u0007 ‮위험\n';
  const snapshot = { project: { id: 'p', name: 'n\u001b[31m' }, screen: { id: 's', title: 't' }, revision: 3,
    review: { title: 'a\u001b[1mb', source, digest: sha(source), status: 'pending', approvedAt: null } };
  let out = '';
  renderReview(snapshot, text => { out += text; });
  assert.doesNotMatch(out, /[\u001b\u0007\r‮]/);
  assert.match(out, /⟦U\+001B⟧/);
  assert.match(out, /주의: 제어/);
  assert.equal(snapshot.review.source, source);
  assert.equal(terminalText('plain\n\t한글').altered, 0);
});
