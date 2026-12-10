import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { hash } from '../lib/policy.mjs';
import { policyImplementation, verifyPolicyImplementation } from '../lib/policy-implementation.mjs';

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
    assert.equal((await lookup())[0].status, 'failed');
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
