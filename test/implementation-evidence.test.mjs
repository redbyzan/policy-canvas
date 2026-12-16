import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { hash } from '../lib/policy.mjs';
import { policyImplementation, policyImplementationResponse, verifyPolicyImplementation } from '../lib/policy-implementation.mjs';

test('저장소의 구현 근거는 실제 소스에서 한 곳을 가리킨다', () => {
  const root = new URL('../', import.meta.url);
  const registry = JSON.parse(readFileSync(new URL('policies/implementations.json', root), 'utf8'));
  for (const entries of Object.values(registry.projects)) {
    for (const entry of entries) {
      for (const { path, anchor, lines } of entry.implementation) {
        const source = readFileSync(new URL(path, root), 'utf8').split(/\r?\n/);
        const description = entry.scenario + ' · ' + path + ' · ' + anchor;
        assert.equal(source.filter(line => line.includes(anchor)).length, 1, description);
        assert.ok(source.findIndex(line => line.includes(anchor)) + lines <= source.length, description);
      }
    }
  }
});

test('공용 브라우저 입력이 바뀌면 연결된 Cucumber 결과 버전만 갱신한다', async t => {
  const root = mkdtempSync(join(tmpdir(), 'canvas-browser-version-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'policies'));
  const source = 'Feature: Canvas\n  Scenario: Open panel\n    Given a panel\n';
  const write = (path, text) => writeFileSync(join(root, path), text);
  write('policies/canvas.feature', source);
  write('panel.js', 'export const panel = true;\n');
  write('transport.js', 'export const ready = false;\n');
  write('steps.mjs', '// Test support\n');
  const sharedInputs = ['transport.js', ...Array.from({ length: 65 }, (_, index) => 'browser-module-' + index + '.js')];
  for (const module of sharedInputs.slice(1)) write(module, 'export {};\n');
  const entry = {
    policyFile: 'policies/canvas.feature', policySha256: hash(source), scenario: 'Open panel',
    implementation: [{ path: 'panel.js', anchor: 'export const panel', lines: 1 }],
    checks: [{ path: 'steps.mjs', test: 'panel' }],
    cucumber: { support: ['steps.mjs'], inputGroup: 'browser' },
  };
  write('policies/implementations.json', JSON.stringify({
    version: 1, projects: { canvas: [entry] }, cucumberInputGroups: { browser: sharedInputs },
  }));
  const tests = async () => (await policyImplementation(root, 'canvas', source, true))[0].productTests;
  const [beforeNode, beforeCucumber] = await tests();
  assert.ok(beforeCucumber.version);
  write('transport.js', 'export const ready = true;\n');
  const [afterNode, afterCucumber] = await tests();
  assert.equal(afterNode.version, beforeNode.version);
  assert.notEqual(afterCucumber.version, beforeCucumber.version);
  assert.equal(afterCucumber.runnable, true);
  rmSync(join(root, 'transport.js'));
  assert.equal((await tests())[1].status, 'unavailable');
});

test('구현 검사 결과는 연결된 정책과 실제 소스 버전에만 적용한다', async () => {
  const root = mkdtempSync(join(tmpdir(), 'canvas-implementation-'));
  try {
    mkdirSync(join(root, 'policies'));
    const policy = 'Feature: Login\n  Scenario: Open form\n    Given a visitor\n    When the visitor opens login\n    Then the form is visible\n';
    const source = 'export const form = true;\n';
    writeFileSync(join(root, 'policies/login.feature'), policy);
    writeFileSync(join(root, 'product.mjs'), source);
    writeFileSync(join(root, 'login.test.mjs'), "import { test } from 'node:test';\ntest('the form is visible', () => {});\n");
    const entry = { policyFile:'policies/login.feature', policySha256:hash(policy), scenario:'Open form',
      implementation:[{ path:'product.mjs', anchor:'export const form', lines:1, description:'Product entry' }],
      checks:[{path:'login.test.mjs', test:'the form is visible'}] };
    writeFileSync(join(root, 'policies/implementations.json'), JSON.stringify({ version:1, projects:{ login:[entry] } }));
    const lookup = (project = 'login', text = policy) => policyImplementation(root, project, text);
    assert.equal((await lookup())[0].status, 'unverified');
    assert.equal(verifyPolicyImplementation(root, 'login'), true);
    const [verified] = await lookup();
    assert.equal(verified.status, 'passed');
    assert.equal(verified.implementation[0].excerpt, source.trim());
    assert.deepEqual(await lookup('other'), []);
    assert.deepEqual(await lookup('login', policy.replace('is visible','is concealed')), []);
    writeFileSync(join(root, 'product.mjs'), source.replace('true', 'false'));
    assert.equal((await lookup())[0].status, 'unverified');
    writeFileSync(join(root, 'login.test.mjs'), "import { test } from 'node:test';\ntest('another test', () => {});\n");
    assert.equal(verifyPolicyImplementation(root, 'login'), false);
    // A missing selected test is an execution error, not a verdict.
    assert.equal((await lookup())[0].status, 'unverified');
    assert.match((await lookup())[0].productTests[0].lastAttempt.message, /찾지 못/);
    rmSync(join(root, 'product.mjs'));
    assert.equal((await lookup())[0].status, 'unavailable');
  } finally {
    rmSync(root, { recursive:true, force:true });
  }
});

test('101번째 구현 연결도 표시하고 개발 완료 후 현재 버전의 Cucumber 테스트를 실행한다', { timeout: 30_000 }, async () => {
  const [{ mkdir, writeFile, symlink }, { spawnSync }, { fileURLToPath }, { fixture, unusedPort, waitForServer, api }] = await Promise.all([
    import('node:fs/promises'), import('node:child_process'), import('node:url'), import('./cucumber/canvas-fixture.mjs'),
  ]);
  const product = await fixture();
  try {
    const server = product.launch(await unusedPort(), true);
    await waitForServer(server, server.origin);
    const root = product.directory;
    const git = args => {
      const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr);
      return result.stdout.trim();
    };
    git(['init', '--quiet']);
    git(['-c', 'user.name=Canvas Test', '-c', 'user.email=canvas@example.test', '-c', 'commit.gpgsign=false',
      'commit', '--quiet', '--allow-empty', '-m', '검증 기준']);
    const baseline = git(['rev-parse', 'HEAD']);
    const packageRoot = fileURLToPath(new URL('../node_modules', import.meta.url));
    await symlink(packageRoot, join(root, 'node_modules'), 'dir');
    const policyDraftId = 'draft-' + '1'.repeat(32);
    const input = { title: '신규 접수 화면', scenario: '신규 접수', given: '접수 화면이 열려 있다',
      when: '접수를 제출한다', then: '등록 완료를 표시한다' };
    await api(server, '/api/create-unlinked-policy', { policyDraftId, input });
    const request = { screenId: 'manual-' + '2'.repeat(32), policyDraftId,
      input: { title: input.title, summary: '접수 화면입니다.', sections: [{ title: '접수', content: '접수 상태를 표시합니다.' }] } };
    const { version } = await api(server, '/api/screen-change-preview', { ...request, operation: '/api/create-screen' });
    const { receipt } = await api(server, '/api/create-screen', { ...request, reviewVersion: version });
    const { state } = await api(server);
    const policy = state.screens[receipt.id].draft;
    const selector = { frameId: receipt.id, policyId: 'workspace:draft', digest: policy.digest, scenario: input.scenario };
    let view = await api(server, '/api/policy-implementation', selector);
    assert.equal(view.needsCompletion, true);
    assert.deepEqual(view.evidence, []);

    await mkdir(join(root, 'policies'));
    const implementation = "export function submit() { return '등록 완료'; }\n";
    await writeFile(join(root, 'product.mjs'), implementation);
    await writeFile(join(root, 'policies/registration.feature'), policy.source);
    await writeFile(join(root, 'registration.steps.mjs'), `import { Given, When, Then } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { submit } from './product.mjs';
Given('접수 화면이 열려 있다', function () { assert.equal(typeof submit, 'function'); });
When('접수를 제출한다', function () { this.result = submit(); });
Then('등록 완료를 표시한다', function () { assert.equal(this.result, '등록 완료'); });
`);
    const mapping = {
      policyFile: 'policies/registration.feature', policySha256: hash(policy.source), scenario: input.scenario, baseCommit: baseline,
      implementation: [{ path: 'product.mjs', anchor: 'export function submit', lines: 1 }], checks: [],
      cucumber: { support: ['registration.steps.mjs'] },
    };
    const precedingScenarios = Array.from({ length: 100 }, (_, index) => '기존 접수 ' + (index + 1));
    const precedingPolicy = 'Feature: 기존 접수\n' + precedingScenarios.map(scenario =>
      '  Scenario: ' + scenario + '\n    Given 접수 화면이 열려 있다\n').join('');
    const precedingFile = 'policies/existing-registration.feature';
    await writeFile(join(root, precedingFile), precedingPolicy);
    const precedingDigest = hash(precedingPolicy);
    const precedingEntries = precedingScenarios.map(scenario => ({
      ...mapping, policyFile: precedingFile, policySha256: precedingDigest, scenario,
    }));
    const writeMapping = entry => writeFile(join(root, 'policies/implementations.json'),
      JSON.stringify({ version: 1, projects: { [product.id]: [...precedingEntries, entry] } }));
    await writeMapping(mapping);
    const run = () => api(server, '/api/policy-implementation/run', selector);
    view = await api(server, '/api/policy-implementation', selector);
    assert.deepEqual(view.evidence.map(record => record.scenario), [input.scenario]);
    assert.equal(view.evidence[0].implementation[0].change.kind, 'added');
    assert.match(view.evidence[0].implementation[0].change.diff, /export function submit/);
    assert.equal(view.evidence[0].cucumber.runnable, false);
    await assert.rejects(run, /개발 완료가 기록된 뒤/);

    const implementationFiles = ['policies/registration.feature', precedingFile, 'product.mjs',
      'registration.steps.mjs', 'policies/implementations.json'];
    git(['add', '--', ...implementationFiles]);
    git(['-c', 'user.name=Canvas Test', '-c', 'user.email=canvas@example.test', '-c', 'commit.gpgsign=false',
      'commit', '--quiet', '-m', '신규 접수 화면의 정책, 구현과 테스트']);
    assert.deepEqual(git(['diff', '--name-only', baseline, 'HEAD']).split('\n').sort(), implementationFiles.sort());

    const cli = fileURLToPath(new URL('../scripts/policy-canvas.mjs', import.meta.url));
    const markComplete = () => spawnSync(process.execPath, [cli, 'complete-implementation', '--project', product.id,
      '--screen', receipt.id, '--policy', 'policies/registration.feature'], { cwd: root, encoding: 'utf8' });
    await writeFile(join(root, 'registration[steps].mjs'), 'export {};\n');
    await writeMapping({ ...mapping, cucumber: { support: ['registration[steps].mjs'] } });
    assert.equal(markComplete().status, 1);
    await writeMapping(mapping);
    const complete = markComplete();
    assert.equal(complete.status, 0, complete.stderr);
    view = await api(server, '/api/policy-implementation', selector);
    assert.equal(view.evidence[0].cucumber.runnable, true);
    const checked = (await run()).evidence[0].cucumber.result;
    assert.equal(checked.status, 'passed');
    assert.equal(checked.cases, 1);
    assert.equal(checked.outcomes.PASSED, 3);

    const secondDraftId = 'draft-' + '3'.repeat(32);
    await api(server, '/api/create-unlinked-policy', { policyDraftId: secondDraftId, input });
    const secondRequest = { ...request, screenId: 'manual-' + '4'.repeat(32), policyDraftId: secondDraftId };
    const secondPreview = await api(server, '/api/screen-change-preview', { ...secondRequest, operation: '/api/create-screen' });
    const second = await api(server, '/api/create-screen', { ...secondRequest, reviewVersion: secondPreview.version });
    const secondSelector = { ...selector, frameId: second.receipt.id, digest: second.policyDigest };
    const secondView = await api(server, '/api/policy-implementation', secondSelector);
    assert.equal(secondView.evidence[0].cucumber.blocked, true);
    assert.equal(secondView.evidence[0].cucumber.result, null);
    await assert.rejects(() => api(server, '/api/policy-implementation/run', secondSelector), /개발 완료가 기록된 뒤/);

    await writeFile(join(root, 'product.mjs'), implementation.replace('등록 완료', '접수 오류'));
    view = await api(server, '/api/policy-implementation', selector);
    assert.equal(view.evidence[0].cucumber.blocked, true);
    assert.equal(view.evidence[0].cucumber.result, null);
    await assert.rejects(run, /개발 완료가 기록된 뒤/);
  } finally {
    await product.close();
  }
});

test('Node 판정과 실행 오류를 분리하고 이전 판정은 같은 정책·시나리오 계보만 보여 준다', async () => {
  const root = mkdtempSync(join(tmpdir(), 'canvas-product-tests-'));
  try {
    mkdirSync(join(root, 'policies'));
    const policy = 'Feature: Login\n  Scenario: Open form\n    Given a visitor\n    Then the form is visible\n';
    const other = policy.replace('Open form', 'Other form');
    writeFileSync(join(root, 'policies/login.feature'), policy);
    writeFileSync(join(root, 'product.mjs'), 'export const form = true;\n');
    const suite = body => writeFileSync(join(root, 'login.test.mjs'), "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\n" + body);
    suite("test('visible', () => {});\n");
    const entry = { policyFile: 'policies/login.feature', policySha256: hash(policy), scenario: 'Open form',
      implementation: [{ path: 'product.mjs', anchor: 'export const form', lines: 1 }], checks: [{ path: 'login.test.mjs', test: 'visible' }] };
    const registry = entries => writeFileSync(join(root, 'policies/implementations.json'), JSON.stringify({ version: 1, projects: { login: entries } }));
    registry([entry]);
    const view = (text = policy, screenId) => policyImplementationResponse(root, 'login', text, false, screenId);
    const store = join(root, '.policy-canvas/implementation-receipts.json');
    mkdirSync(join(root, '.policy-canvas'));
    const legacy = 'f'.repeat(64);
    writeFileSync(store, JSON.stringify({ version: 1, projects: { login: { [legacy]: { checkedAt: '2020-01-01T00:00:00.000Z', status: 'passed' } } } }));
    assert.equal(verifyPolicyImplementation(root, 'login'), true);
    let node = (await view()).evidence[0].productTests[0];
    assert.equal(node.kind, 'node');
    assert.equal(node.runnable, false);
    assert.equal(node.status, 'passed');
    assert.deepEqual(node.previous, []);
    assert.equal(JSON.parse(readFileSync(store, 'utf8')).projects.login[legacy].status, 'passed', 'legacy record is preserved');

    // A failed assertion is a verdict.
    suite("test('visible', () => assert.equal(1, 2));\n");
    assert.equal(verifyPolicyImplementation(root, 'login'), false);
    const failed = (await view()).evidence[0].productTests[0];
    assert.equal(failed.status, 'failed');
    assert.equal(failed.lastAttempt, undefined);
    assert.deepEqual(failed.previous.map(item => item.status), ['passed']);
    assert.equal(failed.previous[0].policyDigest, hash(policy));

    // A syntax error is an execution error; the existing verdict for the same input survives it.
    suite("test('visible', () => assert.equal(1, 2));\nthis is not javascript(\n");
    assert.equal(verifyPolicyImplementation(root, 'login'), false);
    assert.equal((await view()).evidence[0].productTests[0].status, 'unverified');
    suite("test('visible', () => assert.equal(1, 2));\n");
    assert.equal((await view()).evidence[0].productTests[0].status, 'failed');
    assert.equal((await view()).evidence[0].productTests[0].lastAttempt, undefined);
    suite("test('visible', () => {});\n");
    assert.equal(verifyPolicyImplementation(root, 'login'), true);
    suite("test('visible', () => assert.equal(1, 2));\n");
    writeFileSync(join(root, 'product.mjs'), 'export const form = true;\nexport const noise = 1;\n');
    assert.equal((await view()).evidence[0].productTests[0].status, 'unverified');
    writeFileSync(join(root, 'product.mjs'), 'export const form = true;\n');
    writeFileSync(join(root, 'login.test.mjs'), "import { test } from 'node:test';\ntest('visible', () => {});\nthrow new Error('boom');\n");
    assert.equal(verifyPolicyImplementation(root, 'login'), false);
    const errored = (await view()).evidence[0].productTests[0];
    assert.equal(errored.status, 'unverified');
    assert.ok(errored.lastAttempt.message);

    // Same scenario title in a different policy file never supplies history.
    writeFileSync(join(root, 'policies/other.feature'), other);
    registry([entry, { ...entry, policyFile: 'policies/other.feature', policySha256: hash(other), scenario: 'Other form' }]);
    assert.deepEqual((await view(other)).evidence[0].productTests[0].previous, []);

    // A changed policy without a mapping keeps history only when the policy file is a known source of the selection.
    const revised = policy.replace('is visible', 'is shown');
    const without = await view(revised);
    assert.deepEqual(without.evidence, []);
    assert.equal(without.needsReconnection, undefined);
    writeFileSync(join(root, 'policies/login.feature'), revised);
    registry([entry]);
    const reconnect = await view(revised);
    assert.equal(reconnect.needsReconnection, true);
    assert.equal(reconnect.evidence[0].historical, true);
    assert.equal(reconnect.evidence[0].productTests[0].status, 'unavailable');
    assert.equal(reconnect.evidence[0].productTests[0].version, undefined);
    assert.ok(reconnect.evidence[0].productTests[0].previous.length > 0);
    assert.equal((await policyImplementation(root, 'login', revised)).length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
