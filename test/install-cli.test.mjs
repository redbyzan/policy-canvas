import { test } from 'node:test';
import { once } from 'node:events';
import { createServer } from 'node:net';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'smol-toml';
import { installCodexMcp } from '../lib/codex-mcp-install.mjs';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const cli = resolve(packageRoot, 'scripts/policy-canvas.mjs');

function consumer({ scripts = {}, committed = {}, working = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'policy-canvas-cli-'));
  mkdirSync(join(root, 'policies'));
  mkdirSync(join(root, 'build'));
  writeFileSync(join(root, 'build', 'project.json'), '{}');
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'consumer', private: true, type: 'module', scripts }, null, 2));
  for (const [path, body] of Object.entries(committed)) writeFileSync(join(root, path), body);
  spawnSync('git', ['init', '-q'], { cwd: root });
  spawnSync('git', ['config', 'user.email', 'test@example.com'], { cwd: root });
  spawnSync('git', ['config', 'user.name', 'Test'], { cwd: root });
  spawnSync('git', ['add', '.'], { cwd: root });
  spawnSync('git', ['commit', '-qm', 'base'], { cwd: root });
  for (const [path, body] of Object.entries(working)) writeFileSync(join(root, path), body);
  return root;
}

function feature(name) {
  return `# language: ko\n기능: ${name}\n  시나리오: ${name} 시나리오\n    만약 무엇이\n    그러면 이렇게\n`;
}

function writeConfig(root, config) {
  mkdirSync(join(root, '.policy-canvas'), { recursive: true });
  writeFileSync(join(root, '.policy-canvas', 'config.json'), JSON.stringify(config, null, 2));
}

function run(root, args, env = {}) {
  return spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, ...env } });
}

function baseConfig(extra = {}) {
  return { version: 1, port: 18479, projectBuild: 'build', policyRoot: 'policies',
    scenarioBindings: {}, removalBindings: {}, ...extra };
}

const clean = roots => () => roots.forEach(root => rmSync(root, { recursive: true, force: true }));

test('project MCP setup preserves existing TOML and is safe to repeat', t => {
  const root = mkdtempSync(join(tmpdir(), 'pc-codex-mcp-'));
  t.after(clean([root]));
  const folder = join(root, '.codex');
  mkdirSync(folder);
  const config = join(folder, 'config.toml');
  const original = '# Existing settings\r\nmodel = "custom"\r\n[mcp_servers.other]\r\ncommand = "other"';
  writeFileSync(config, original);

  assert.equal(installCodexMcp(root), 'written');
  const installed = readFileSync(config, 'utf8');
  assert.ok(installed.startsWith(original + '\r\n\r\n'));
  assert.deepEqual(JSON.parse(JSON.stringify(parse(installed))), { model: 'custom', mcp_servers: {
    other: { command: 'other' },
    policy_canvas: { command: 'node', args: ['node_modules/@redbyzan/policy-canvas/scripts/policy-canvas.mjs', 'mcp'],
      env_vars: ['POLICY_CANVAS_MCP_URL'] },
  } });
  assert.equal(installCodexMcp(root), 'existing');
  assert.equal(readFileSync(config, 'utf8'), installed);

  const custom = '["mcp_servers"."policy_canvas"]\ncommand = "custom"\nenabled = false\n';
  writeFileSync(config, custom);
  assert.equal(installCodexMcp(root), 'existing');
  assert.equal(readFileSync(config, 'utf8'), custom);
});

test('project MCP setup preserves an inline server table and its surrounding settings', t => {
  const root = mkdtempSync(join(tmpdir(), 'pc-codex-mcp-inline-'));
  t.after(clean([root]));
  const folder = join(root, '.codex');
  mkdirSync(folder);
  const config = join(folder, 'config.toml');
  for (const key of ['mcp_servers', '"mcp\\u005fservers"', "'mcp_servers'"]) {
    const prefix = '# Keep this\n' + key + ' = { other = { command = "node", args = ["}"] }';
    const suffix = '} # Keep this too\nmodel = "custom"\n';
    writeFileSync(config, prefix + ' ' + suffix);
    assert.equal(installCodexMcp(root), 'written');
    const installed = readFileSync(config, 'utf8');
    assert.ok(installed.startsWith(prefix));
    assert.ok(installed.endsWith(suffix));
    const parsed = parse(installed);
    assert.equal(parsed.mcp_servers.other.command, 'node');
    assert.equal(parsed.mcp_servers.policy_canvas.command, 'node');
    assert.equal(installCodexMcp(root), 'existing');
    assert.equal(readFileSync(config, 'utf8'), installed);
  }
});

test('Codex notifications select an executable that supports queue', t => {
  const root = mkdtempSync(join(tmpdir(), 'pc-codex-queue-'));
  t.after(clean([root]));
  const unsupported = join(root, 'unsupported');
  const supported = join(root, 'supported');
  mkdirSync(unsupported);
  mkdirSync(supported);
  writeFileSync(join(unsupported, 'codex'), '#!/bin/sh\n[ "$1" = --version ] || exit 1\nprintf "codex-cli 999.0.0\\n"\n', { mode: 0o700 });
  writeFileSync(join(supported, 'codex'), [
    '#!/bin/sh',
    'case "$1:$2" in',
    '  --version:) printf "codex-cli 998.0.0\\n" ;;',
    '  queue:--help) printf "%s\\n" "--thread --message" ;;',
    '  queue:--thread) printf "%s" "$3" > queue-test.txt ;;',
    '  *) exit 1 ;;',
    'esac',
  ].join('\n'), { mode: 0o700 });
  const module = new URL('../lib/codex.mjs', import.meta.url).href;
  const script = 'const queue = await (await import(process.argv[1])).codexHandoffQueue({ cwd: process.cwd(), threadId: "test-thread" });' +
    'await queue({ projectId: "test", requestId: "test-request", approvalUrl: "http://127.0.0.1:18473/" });';
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script, module], {
    cwd: root, encoding: 'utf8', env: { ...process.env, PATH: [unsupported, supported, process.env.PATH].join(':') },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(join(root, 'queue-test.txt'), 'utf8'), 'test-thread');
});

test('project MCP setup leaves invalid and linked config files untouched', t => {
  const root = mkdtempSync(join(tmpdir(), 'pc-codex-mcp-conflict-'));
  t.after(clean([root]));
  const folder = join(root, '.codex');
  mkdirSync(folder);
  const config = join(folder, 'config.toml');
  writeFileSync(config, 'invalid = [');
  assert.throws(() => installCodexMcp(root), /invalid TOML/);
  assert.equal(readFileSync(config, 'utf8'), 'invalid = [');
  rmSync(config);
  const other = join(root, 'other.toml');
  writeFileSync(other, '# Leave this alone.\n');
  symlinkSync(other, config);
  assert.throws(() => installCodexMcp(root), /regular file/);
  assert.equal(readFileSync(other, 'utf8'), '# Leave this alone.\n');
});

test('init creates config and gitignore, refuses overwrite and unsafe paths', () => {
  const root = consumer();
  const again = run(root, ['init', '--project-build', 'build']);
  assert.equal(again.status, 0, again.stderr);
  const config = JSON.parse(readFileSync(join(root, '.policy-canvas', 'config.json'), 'utf8'));
  assert.equal(config.projectBuild, 'build');
  assert.equal(config.port, 18479);
  assert.match(readFileSync(join(root, '.policy-canvas', '.gitignore'), 'utf8'), /state\/\n/);
  const repeat = run(root, ['init', '--project-build', 'build']);
  assert.equal(repeat.status, 1, 'must not overwrite');
  assert.match(repeat.stderr, /초기화/);
  assert.notEqual(run(root, ['init', '--project-build', '/etc']).status, 0, 'absolute path rejected');
  assert.notEqual(run(root, ['init', '--project-build', '../outside']).status, 0, 'escaping path rejected');
  assert.notEqual(run(root, ['init', '--project-build', 'missing-dir']).status, 0, 'missing build dir rejected');
  rmSync(root, { recursive: true, force: true });
});

test('check fails closed on missing scenario binding', () => {
  const root = consumer({ working: { 'policies/login.feature': feature('로그인') } });
  writeConfig(root, baseConfig());
  const result = run(root, ['check', '--base', 'HEAD']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /policies\/login\.feature::로그인 시나리오/);
  assert.match(result.stderr, /바인딩이 없습니다/);
  rmSync(root, { recursive: true, force: true });
});

test('check rejects stale binding for a scenario that no longer exists', () => {
  const root = consumer({ working: { 'policies/login.feature': feature('로그인') } });
  writeConfig(root, baseConfig({
    scenarioBindings: { 'policies/login.feature::사라진 시나리오': 'test:gone' },
  }));
  const result = run(root, ['check', '--base', 'HEAD']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /오래된 바인딩/);
  rmSync(root, { recursive: true, force: true });
});

test('check rejects duplicate scenario names', () => {
  const two = '# language: ko\n기능: 로그인\n  시나리오: 하나\n    만약 a\n    그러면 b\n  시나리오: 둘\n    만약 a\n    그러면 b\n';
  const duplicate = consumer({
    working: { 'policies/login.feature': two.replace('시나리오: 둘', '시나리오: 하나') },
  });
  writeConfig(duplicate, baseConfig({
    scenarioBindings: { 'policies/login.feature::하나': 'test:login' },
  }));
  const duplicateResult = run(duplicate, ['check', '--base', 'HEAD']);
  assert.equal(duplicateResult.status, 1);
  assert.match(duplicateResult.stderr, /중복/);

  clean([duplicate])();
});

test('check fails closed on deleted policy without removal binding or with unknown script', () => {
  const unbound = consumer({ committed: { 'policies/old.feature': feature('이전정책') } });
  spawnSync('git', ['rm', '-q', 'policies/old.feature'], { cwd: unbound });
  writeConfig(unbound, baseConfig());
  const unboundResult = run(unbound, ['check', '--base', 'HEAD']);
  assert.equal(unboundResult.status, 1);
  assert.match(unboundResult.stderr, /removalBindings/);

  const unknown = consumer({ committed: { 'policies/old.feature': feature('이전정책') } });
  spawnSync('git', ['rm', '-q', 'policies/old.feature'], { cwd: unknown });
  writeConfig(unknown, baseConfig({ removalBindings: { 'policies/old.feature': 'test:missing-script' } }));
  const unknownResult = run(unknown, ['check', '--base', 'HEAD']);
  assert.equal(unknownResult.status, 1);
  assert.match(unknownResult.stderr, /npm 스크립트 바인딩이 없습니다/);
  clean([unbound, unknown])();
});

test('check propagates failing binding script and receives feature/scenario data', () => {
  const root = consumer({
    scripts: {
      'test:login': 'node failing-test.mjs',
    },
    working: { 'policies/login.feature': feature('로그인') },
  });
  writeFileSync(join(root, 'failing-test.mjs'), `
    const [feature, scenario] = process.argv.slice(2);
    if (feature === process.env.POLICY_CANVAS_FEATURE && scenario === process.env.POLICY_CANVAS_SCENARIO) {
      console.log('exact arguments received');
      process.exitCode = 1;
    }
  `);
  writeConfig(root, baseConfig({
    scenarioBindings: { 'policies/login.feature::로그인 시나리오': 'test:login' },
  }));
  const result = run(root, ['check', '--base', 'HEAD']);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /exact arguments received/);
  assert.match(result.stderr, /실패했습니다/);
  rmSync(root, { recursive: true, force: true });
});

test('check passes new, modified and deleted policies without any model', () => {
  const root = consumer({
    scripts: {
      'test:login': 'npm run verify:policy --',
      'verify:removed': 'npm run verify:policy --',
      'verify:policy': 'node verify-policy.mjs',
    },
    committed: { 'policies/old.feature': feature('이전정책'), 'policies/modified.feature': feature('수정') },
    working: { 'policies/login.feature': feature('로그인'), 'policies/modified.feature': feature('수정').replace('이렇게', '새 결과') },
  });
  writeFileSync(join(root, 'verify-policy.mjs'), `
    import assert from 'node:assert/strict';
    const [feature, scenario] = process.argv.slice(2);
    assert.equal(process.env.POLICY_CANVAS_FEATURE, feature);
    assert.equal(process.env.POLICY_CANVAS_SCENARIO, scenario ?? '');
    const names = { 'policies/login.feature': '로그인 시나리오', 'policies/modified.feature': '수정 시나리오' };
    assert.equal(scenario, names[feature]);
  `);
  spawnSync('git', ['rm', '-q', 'policies/old.feature'], { cwd: root });
  writeConfig(root, baseConfig({
    scenarioBindings: {
      'policies/login.feature::로그인 시나리오': 'test:login',
      'policies/modified.feature::수정 시나리오': 'test:login',
    },
    removalBindings: { 'policies/old.feature': 'verify:removed' },
  }));
  const result = run(root, ['check', '--base', 'HEAD']);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.match(result.stdout, /3 바인딩/);
  assert.ok(!existsSync(join(root, '.local')), 'no runtime state in repo root');
  rmSync(root, { recursive: true, force: true });
});

test('dev isolates state and ignores ambient POLICY_CANVAS_* environment', { timeout: 10_000 }, async t => {
  const root = consumer();
  t.after(clean([root]));
  const probe = createServer();
  await once(probe.listen(0, '127.0.0.1'), 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  const init = run(root, ['init', '--project-build', 'build', '--port', String(port)]);
  assert.equal(init.status, 0, init.stderr);
  const dev = spawn(process.execPath, [cli, 'dev'], {
    cwd: root, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, POLICY_CANVAS_PORT: '19999', POLICY_CANVAS_PROJECT: '/elsewhere' },
  });
  const exit = once(dev, 'exit');
  try {
    const expected = 'http://127.0.0.1:' + port;
    const output = await Promise.race([
      once(dev.stdout, 'data').then(([chunk]) => chunk.toString()),
      exit.then(() => { throw new Error('dev exited before startup'); }),
    ]);
    assert.ok(output.includes(expected), output);
    assert.equal((await fetch(expected + '/api/workspace')).status, 200);
    assert.ok(existsSync(join(root, '.policy-canvas', 'state', 'projects.json')));
  } finally {
    dev.kill('SIGTERM');
    await exit;
  }
});
