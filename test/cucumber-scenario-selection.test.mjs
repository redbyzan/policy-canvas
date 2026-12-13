import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { hash } from '../lib/policy.mjs';
import { policyImplementation, runPolicyCucumber } from '../lib/policy-implementation.mjs';

const worker = fileURLToPath(new URL('../lib/policy-cucumber-worker.mjs', import.meta.url));
const packages = fileURLToPath(new URL('../node_modules', import.meta.url));
const project = 'selection';
const steps = `import { Given } from '@cucumber/cucumber';
import { appendFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
Given('trace {string}', function (label) {
  appendFileSync(join(process.cwd(), 'trace.log'), label + '\\n');
  if (label.includes('fail') || (label === 'toggle' && existsSync(join(process.cwd(), 'fail.flag')))) throw new Error('synthetic failure');
});
`;

function workspace(support = steps) {
  const root = mkdtempSync(join(tmpdir(), 'canvas-selection-'));
  mkdirSync(join(root, 'policies'));
  symlinkSync(packages, join(root, 'node_modules'), 'dir');
  writeFileSync(join(root, 'product.mjs'), 'export const product = true;\n');
  writeFileSync(join(root, 'selection.steps.mjs'), support);
  const link = (text, titles) => {
    writeFileSync(join(root, 'policies/selection.feature'), text);
    const entries = titles.map(scenario => ({ policyFile: 'policies/selection.feature', policySha256: hash(text), scenario,
      implementation: [{ path: 'product.mjs', anchor: 'export const product', lines: 1 }], checks: [],
      cucumber: { support: ['selection.steps.mjs'] } }));
    writeFileSync(join(root, 'policies/implementations.json'), JSON.stringify({ version: 1, projects: { [project]: entries } }));
  };
  const trace = () => {
    const path = join(root, 'trace.log');
    if (!existsSync(path)) return [];
    const lines = readFileSync(path, 'utf8').trim().split('\n');
    rmSync(path);
    return lines;
  };
  const receipts = join(root, '.policy-canvas/cucumber-receipts.json');
  return { root, link, trace, receipts,
    run: (text, title) => runPolicyCucumber(root, project, text, title),
    view: async (text, title) => (await policyImplementation(root, project, text, true)).find(item => item.scenario === title).cucumber };
}

test('일반 시나리오는 선택한 선언 하나와 그 단계만 실행하고 저장한다', { timeout: 60_000 }, async () => {
  const work = workspace();
  try {
    const target = 'Pay (50%) [a.b]+';
    const text = `Feature: Selection
  Scenario: ${target}
    Given trace "target"
  Scenario: ${target} extra
    Given trace "fail-suffix"
  Scenario: Early ${target}
    Given trace "fail-prefix"
  Scenario: Pay 50% a
    Given trace "fail-regex"
  Scenario: Failing sibling
    Given trace "fail-sibling"
  Scenario Outline: <name>
    Given trace "fail-outline-<n>"
    Examples:
      | name | n |
      | ${target} | 1 |
`;
    work.link(text, [target, 'Failing sibling']);
    const result = await work.run(text, target);
    assert.deepEqual(work.trace(), ['target']);
    assert.equal(result.status, 'passed');
    assert.equal(result.cases, 1);
    assert.deepEqual(result.outcomes, { PASSED: 1 });
    const stored = Object.values(JSON.parse(readFileSync(work.receipts, 'utf8')).projects[project]);
    assert.equal(stored.length, 1);
    assert.equal(stored[0].cases, 1);
    assert.equal((await work.view(text, target)).result.status, 'passed');
    assert.equal((await work.view(text, 'Failing sibling')).result, null);
  } finally {
    rmSync(work.root, { recursive: true, force: true });
  }
});

test('Outline은 선택한 선언의 모든 Examples 행을 실행해 원래 제목 하나에 합산한다', { timeout: 60_000 }, async () => {
  const work = workspace();
  try {
    const title = 'Transfer <amount> to <who>';
    const text = (last = 'cy') => `Feature: Outline
  Scenario Outline: ${title}
    Given trace "row <amount>-<who>"
    Then trace "done <amount>"
    Examples: First
      | amount | who |
      | 10 | ann |
      | 20 | bob |
    Examples: Second
      | amount | who |
      | 30 | ${last} |
  Scenario: Other
    Given trace "fail-other"
  Scenario Outline: Other <x>
    Given trace "fail-other-<x>"
    Examples:
      | x |
      | 1 |
`;
    work.link(text(), [title]);
    const result = await work.run(text(), title);
    assert.deepEqual(work.trace(), ['row 10-ann', 'done 10', 'row 20-bob', 'done 20', 'row 30-cy', 'done 30']);
    assert.equal(result.status, 'passed');
    assert.equal(result.cases, 3);
    assert.equal(result.outcomes.PASSED, 6);
    assert.equal(Object.keys(JSON.parse(readFileSync(work.receipts, 'utf8')).projects[project]).length, 1);

    work.link(text('fail'), [title]);
    const failed = await work.run(text('fail'), title);
    assert.equal(work.trace().length, 5);
    assert.equal(failed.status, 'failed');
    assert.equal(failed.cases, 3);
  } finally {
    rmSync(work.root, { recursive: true, force: true });
  }
});

test('모호하거나 비어 있는 선택은 실행하지 않고 기존 기록을 보존한다', { timeout: 60_000 }, async () => {
  const work = workspace();
  try {
    const text = `Feature: Dup
  Scenario: Ok
    Given trace "toggle"
  Scenario: Same
    Given trace "x"
  Rule: R
    Scenario: Same
      Given trace "y"
  Scenario Outline: No block
    Given trace "z <v>"
  Scenario Outline: Empty rows
    Given trace "w <v>"
    Examples:
      | v |
`;
    work.link(text, ['Ok', 'Same', 'No block', 'Empty rows']);
    await work.run(text, 'Ok');
    work.trace();
    const before = readFileSync(work.receipts, 'utf8');
    for (const title of ['Same', 'No block', 'Empty rows']) {
      await assert.rejects(() => work.run(text, title), error => /실행할 수 없습니다/.test(error.message) &&
        !error.message.includes(work.root) && !/[a-f0-9]{64}/.test(error.message));
    }
    assert.deepEqual(work.trace(), []);
    assert.equal(readFileSync(work.receipts, 'utf8'), before);

    const runWorker = (rows, digest = hash(text)) => spawnSync(process.execPath,
      [worker, join(work.root, 'policies/selection.feature'), join(work.root, 'selection.steps.mjs')],
      { cwd: work.root, encoding: 'utf8', input: JSON.stringify({ scenario: 'Ok', line: 2, rows, digest }) });
    const mismatch = runWorker(Array.from({ length: 50000 }, (_, index) => 999 + index));
    assert.equal(mismatch.status, 0, mismatch.stderr);
    assert.ok(JSON.parse(mismatch.stdout.trim().split('\n').at(-1)).mismatch);
    assert.deepEqual(work.trace(), []);
    assert.ok(JSON.parse(runWorker([]).stdout.trim().split('\n').at(-1)).status);
    work.trace();
    assert.ok(JSON.parse(runWorker([], hash(text + ' ')).stdout.trim().split('\n').at(-1)).mismatch);
    assert.deepEqual(work.trace(), []);
  } finally {
    rmSync(work.root, { recursive: true, force: true });
  }
});

test('범위 검증 이전 기록은 현재 결과로 보지 않고 같은 키의 재실행이 갱신한다', { timeout: 60_000 }, async () => {
  const work = workspace();
  try {
    const text = 'Feature: Legacy\n  Scenario: Ok\n    Given trace "toggle"\n';
    work.link(text, ['Ok']);
    await work.run(text, 'Ok');
    const report = JSON.parse(readFileSync(work.receipts, 'utf8'));
    const [key] = Object.keys(report.projects[project]);
    for (const mark of [undefined, 'future-scope']) {
      report.projects[project][key].runScope = mark;
      writeFileSync(work.receipts, JSON.stringify(report));
      const legacy = await work.view(text, 'Ok');
      assert.equal(legacy.result, null);
      assert.equal(legacy.legacy, true);
    }
    assert.equal((await work.run(text, 'Ok')).status, 'passed');
    assert.equal((await work.view(text, 'Ok')).result.status, 'passed');

    report.projects[project][key].runScope = undefined;
    writeFileSync(work.receipts, JSON.stringify(report));
    writeFileSync(join(work.root, 'fail.flag'), '');
    assert.equal((await work.run(text, 'Ok')).status, 'failed');
    const current = await work.view(text, 'Ok');
    assert.equal(current.result.status, 'failed');
    assert.notEqual(current.legacy, true);
  } finally {
    rmSync(work.root, { recursive: true, force: true });
  }
});

test('계획 이후 실행 원문이 바뀌었다 복원되어도 기존 결과를 보존한다', { timeout: 60_000 }, async () => {
  const support = steps + `
import { AfterAll } from '@cucumber/cucumber';
import { readFileSync, writeFileSync } from 'node:fs';
if (existsSync(join(process.cwd(), 'change.flag'))) {
  const feature = join(process.cwd(), 'policies/selection.feature');
  const original = readFileSync(feature, 'utf8');
  writeFileSync(feature, original.replace('original', 'changed'));
  AfterAll(() => writeFileSync(feature, original));
}
`;
  const work = workspace(support);
  try {
    const title = 'Selected';
    const text = 'Feature: Selection\n  Scenario: Selected\n    Given trace "original"\n';
    work.link(text, [title]);
    await work.run(text, title);
    assert.deepEqual(work.trace(), ['original']);
    const before = JSON.parse(readFileSync(work.receipts, 'utf8')).projects.selection;

    writeFileSync(join(work.root, 'change.flag'), '');
    await assert.rejects(() => work.run(text, title), /실행되었는지 확인하지 못해 결과를 저장하지 않았습니다/);
    assert.deepEqual(work.trace(), ['changed']);
    assert.equal(readFileSync(join(work.root, 'policies/selection.feature'), 'utf8'), text);
    const after = JSON.parse(readFileSync(work.receipts, 'utf8')).projects.selection;
    assert.deepEqual(Object.keys(after), Object.keys(before));
    const [version] = Object.keys(before);
    const { lastAttempt, ...verdict } = after[version];
    assert.deepEqual(verdict, before[version]);
    assert.match(lastAttempt.message, /실행되었는지 확인하지 못/);
    const visible = (await policyImplementation(work.root, 'selection', text, true))[0].productTests[0];
    assert.equal(visible.status, 'passed');
    assert.equal(visible.lastAttempt.version, version);
  } finally {
    rmSync(work.root, { recursive: true, force: true });
  }
});
