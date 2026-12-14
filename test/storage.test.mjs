import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createProjectHandler } from '../apps/api/dist/project.js';
import { lockStateDirectory } from '../apps/api/dist/state/lock.js';
import { migrateSnapshots, openSnapshots } from '../apps/api/dist/state/sqlite.js';

const cli = fileURLToPath(new URL('../scripts/policy-canvas.mjs', import.meta.url));
const read = path => JSON.parse(readFileSync(path, 'utf8'));

function write(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value));
}

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'canvas-storage-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return { root, state: join(root, '.policy-canvas', 'state') };
}

function run(root, ...args) {
  return spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8', timeout: 5000 });
}

async function port() {
  const listener = createServer();
  await once(listener.listen(0, '127.0.0.1'), 'listening');
  const address = listener.address();
  await new Promise(resolve => listener.close(resolve));
  return address.port;
}

async function start(root, port) {
  const child = spawn(process.execPath, [cli, 'dev', '--port', String(port)], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  const exit = once(child, 'exit');
  let diagnostics = '';
  child.stderr.setEncoding('utf8').on('data', chunk => diagnostics += chunk);
  await Promise.race([once(child.stdout, 'data'), exit.then(() => { throw new Error(diagnostics); })]);
  return {
    origin: 'http://127.0.0.1:' + port,
    async stop(signal = 'SIGTERM') {
      child.kill(signal);
      await exit;
    },
  };
}

function post(origin, path, key, body) {
  return fetch(origin + path, { method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Policy-Session': key },
    body: JSON.stringify(body), signal: AbortSignal.timeout(5000) });
}

test('CLI commands migrate legacy snapshots, persist changes and export complete JSON state', { timeout: 20000 }, async t => {
  const { root, state } = fixture(t);
  const workspace = { revision: 7, history: [{ role: 'user', text: '기존 대화' }] };
  const extra = { revision: 3, screens: {}, developmentRequestHistory: { saved: { id: 'saved' } } };
  const onboarded = { revision: 2, screens: {}, prototypes: { first: { artifact: 'original' } } };
  const settings = { revision: 4, projects: [{ id: 'extra', name: '추가 프로젝트', repository: '' }] };
  const receipt = join('projects', 'extra', 'handoff-requests', 'original.receipt.json');
  write(join(state, 'workspace.json'), workspace);
  write(join(state, 'projects/extra/workspace.json'), extra);
  write(join(state, 'onboarded-projects/older/workspace.json'), onboarded);
  write(join(state, 'project-settings.json'), settings);
  write(join(state, receipt), { requestId: 'existing-handoff' });
  const attachment = join('projects', 'extra', 'attachment-previews', 'turn', '0');
  mkdirSync(dirname(join(state, attachment)), { recursive: true });
  const originalBytes = Buffer.from([0, 12, 255, 7]);
  writeFileSync(join(state, attachment), originalBytes);
  write(join(root, 'build/project.json'), {});
  const initialized = run(root, 'init', '--project-build', 'build');
  assert.equal(initialized.status, 0, initialized.stderr);

  const migration = run(root, 'storage', 'migrate');
  assert.equal(migration.status, 0, migration.stderr);
  assert.match(run(root, 'storage', 'migrate').stdout, /이미 SQLite/);
  const { store, close } = openSnapshots(state);
  try {
    assert.deepEqual(store.read('workspace.json'), workspace);
    assert.deepEqual(store.read('projects/extra/workspace.json'), extra);
    assert.deepEqual(store.read('onboarded-projects/older/workspace.json'), onboarded);
    assert.equal(store.save('workspace.json', 6, { ...workspace, revision: 7 }), false);
    assert.equal(store.save('projects/missing/workspace.json', 1, { revision: 2 }), false);
  } finally { close(); }

  let server = await start(root, await port());
  let conversationId;
  try {
    const collision = run(root, 'dev', '--port', String(await port()));
    assert.equal(collision.status, 1);
    assert.match(collision.stderr, /같은 상태 폴더/);
    assert.match(run(root, 'storage', 'migrate').stderr, /같은 상태 폴더/);

    const { state: initial, requestKey } = await (await fetch(server.origin + '/api/workspace')).json();
    assert.equal(initial.revision, 7);
    assert.deepEqual(initial.screens.layout.history, workspace.history);
    const requests = await Promise.all(Array.from({ length: 2 }, () =>
      post(server.origin, '/api/conversations', requestKey, { revision: 7, start: 'project-policy' })));
    assert.deepEqual(requests.map(response => response.status).sort(), [201, 409]);
    conversationId = (await requests.find(response => response.status === 201).json()).conversationId;

    const listing = await (await fetch(server.origin + '/api/projects')).json();
    assert.equal(listing.revision, 4);
    const created = await post(server.origin, '/api/projects', listing.requestKey, { revision: 4, name: '이관 뒤 프로젝트' });
    assert.equal(created.status, 201, await created.text());
  } finally { await server.stop(); }

  server = await start(root, await port());
  try {
    const { state: current } = await (await fetch(server.origin + '/api/workspace')).json();
    assert.equal(current.revision, 8);
    assert.ok(current.conversations[conversationId]);
    assert.deepEqual(read(join(state, 'workspace.json')), workspace);
    assert.deepEqual(read(join(state, 'project-settings.json')), settings);
  } finally { await server.stop(); }

  const output = join(root, 'exported-state');
  const exported = run(root, 'storage', 'export', '--output', output);
  assert.equal(exported.status, 0, exported.stderr);
  assert.equal(read(join(output, 'workspace.json')).conversations[conversationId].id, conversationId);
  assert.equal(read(join(output, 'project-settings.json')).revision, 5);
  assert.deepEqual(read(join(output, 'projects/extra/workspace.json')), extra);
  assert.deepEqual(read(join(output, receipt)), { requestId: 'existing-handoff' });
  assert.deepEqual(readFileSync(join(output, attachment)), originalBytes);
  assert.equal(existsSync(join(output, 'sqlite-storage')), false);
  assert.equal(run(root, 'storage', 'export', '--output', output).status, 1);

  const recovered = openSnapshots(output);
  try {
    assert.equal(recovered.store.read('workspace.json').revision, 8);
    assert.equal(recovered.store.read('project-settings.json').revision, 5);
  } finally { recovered.close(); }

  assert.equal(migrateSnapshots(output), true);
  const restored = openSnapshots(output);
  try {
    assert.deepEqual(restored.store.read('workspace.json'), read(join(output, 'workspace.json')));
    assert.deepEqual(restored.store.read('project-settings.json'), read(join(output, 'project-settings.json')));
    assert.deepEqual(restored.store.read('projects/extra/workspace.json'), extra);
  } finally { restored.close(); }

  write(join(state, 'workspace.json'), { ...workspace, revision: 8 });
  assert.throws(() => openSnapshots(state), /SQLite 전환 후 기존 JSON 상태가 변경/);
  assert.equal(run(root, 'storage', 'export', '--output', join(root, 'reconciliation')).status, 0);
  renameSync(join(state, 'sqlite-storage/canvas.sqlite'), join(state, 'saved.sqlite'));
  assert.throws(() => openSnapshots(state), /활성 SQLite 상태 파일/);
});

test('interrupted processes release the state lock and an invalid legacy file leaves JSON active', { timeout: 10000 }, async t => {
  const { root, state } = fixture(t);
  const url = new URL('../apps/api/dist/state/lock.js', import.meta.url).href;
  // Keep the SQLite connection reachable until the holder process exits.
  const holder = spawn(process.execPath, ['--input-type=module', '-e',
    'import { lockStateDirectory } from ' + JSON.stringify(url) +
    '; const unlock = lockStateDirectory(process.argv[1]); process.once("exit", unlock);' +
    ' console.log("locked"); setInterval(() => {}, 1000);', state],
  { stdio: ['ignore', 'pipe', 'pipe'] });
  const exit = once(holder, 'exit');
  try {
    await Promise.race([once(holder.stdout, 'data'), exit.then(() => { throw new Error('Lock holder failed to start'); })]);
    assert.throws(() => lockStateDirectory(state), /같은 상태 폴더/);
  } finally {
    holder.kill('SIGKILL');
    await exit;
  }

  write(join(state, 'workspace.json'), { revision: -1, screens: {} });
  assert.equal(run(root, 'storage', 'migrate').status, 1);
  assert.equal(existsSync(join(state, 'sqlite-storage')), false);
  write(join(state, 'workspace.json'), { revision: 1, screens: {} });
  const migrated = run(root, 'storage', 'migrate');
  assert.equal(migrated.status, 0, migrated.stderr);
});

test('a replaced project handler cannot commit even when its snapshot revision still matches', { timeout: 10000 }, async t => {
  const { state } = fixture(t);
  const persistence = openSnapshots(state);
  t.after(() => persistence.close());
  const server = createHttpServer();
  await once(server.listen(0, '127.0.0.1'), 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const location = { id: 'fixture', name: 'Fixture', repository: '', projectRoot: null, stateDirectory: state };
  let checks = 0;
  const project = createProjectHandler(location, () => [location], origin, () => ++checks === 1, persistence.store, 'workspace.json');
  server.on('request', (req, res) => {
    project.handle(req, res, new URL(req.url, origin), '').catch(error => {
      res.writeHead(error.status ?? 500);
      res.end(error.message);
    });
  });
  const { state: workspace, requestKey } = await (await fetch(origin + '/api/workspace')).json();
  const result = await post(origin, '/api/conversations', requestKey, { revision: workspace.revision, start: 'project-policy' });
  assert.equal(result.status, 409);
  assert.equal(checks, 2);
  assert.equal(persistence.store.read('workspace.json'), undefined);
});
