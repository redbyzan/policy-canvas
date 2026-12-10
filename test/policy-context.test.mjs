import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { hash } from '../lib/policy.mjs';
import { contextCards, createContextScope, maskSecrets } from '../lib/policy-context.mjs';
import { contextServer, contextTools, createContextMcp } from '../lib/policy-context-mcp.mjs';

const card = (text, version = 'a'.repeat(64), extra = {}) => ({ kind: 'policy', label: '정책', version, read: async () => ({ version, text }), ...extra });

test('context scope serves only listed ids, fails stale reads and cites only its ledger', async () => {
  const approved = 'Then 사용자는 password reset 링크를 받는다';
  let current = { version: 'b'.repeat(64), text: approved };
  const scope = createContextScope([
    { ...card('x'), kind: 'scenario', version: 'b'.repeat(64), base: true, read: async () => current },
    card('token = abcd1234efgh', 'c'.repeat(64), { kind: 'code' }),
  ]);
  const [first, second] = scope.index();
  assert.deepEqual(Object.keys(first).sort(), ['id', 'kind', 'label', 'selectedBase', 'version']);
  assert.ok(!JSON.stringify(scope.index()).includes('password reset'));
  assert.ok('error' in await scope.read('0'.repeat(18)));
  assert.equal(scope.baseRead(), false);
  assert.equal((await scope.read(first.id)).text, approved);
  assert.equal(scope.baseRead(), true);
  assert.deepEqual((await scope.citations([first.id, second.id, 'f'.repeat(18)])).map(item => item.version), ['bbbbbbbbbbbb']);
  assert.equal((await scope.read(second.id)).text, 'token: [가림]');
  current = { version: 'd'.repeat(64), text: 'changed' };
  assert.deepEqual(await scope.citations([first.id]), [], 'changed source is not cited');
  assert.match((await scope.read(first.id)).error, /바뀌었습니다/);
  assert.equal(maskSecrets('token = abcd1234efgh'), 'token: [가림]');
});

test('context MCP requires the live turn bearer, is stateless and read-only', async () => {
  let current = true;
  const mcp = createContextMcp('http://127.0.0.1', () => current);
  const listener = createServer((req, res) => mcp.handle(req, res).catch(() => res.end()));
  await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + listener.address().port;
  const controller = new AbortController();
  const scope = createContextScope([card('본문')]);
  const grant = mcp.open('', scope, controller.signal);
  const post = (headers, body, method = 'POST') => fetch(url + '/internal/context-mcp', { method, headers: { 'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream', ...headers }, body: method === 'POST' ? JSON.stringify({ jsonrpc: '2.0', id: 1, ...body }) : undefined });
  try {
    assert.equal(grant.server, contextServer);
    assert.equal((await post({}, { method: 'tools/list' })).status, 401);
    assert.equal((await post({ Authorization: 'Bearer ' + 'a'.repeat(64) }, { method: 'tools/list' })).status, 401);
    assert.equal((await post(grant.headers, {}, 'GET')).status, 405);
    assert.equal((await post(grant.headers, {}, 'DELETE')).status, 405);
    const { result } = await (await post(grant.headers, { method: 'tools/list' })).json();
    assert.deepEqual(result.tools.map(tool => tool.name), contextTools);
    assert.ok(result.tools.every(tool => tool.annotations.readOnlyHint && tool.annotations.destructiveHint === false));
    assert.equal(result.tools[1].annotations.idempotentHint, false);
    const { id } = scope.index()[0];
    const read = await (await post(grant.headers, { method: 'tools/call', params: { name: 'policy_context_read', arguments: { id } } })).json();
    assert.match(read.result.content[0].text, /본문/);
    current = false;
    assert.equal((await post(grant.headers, { method: 'tools/list' })).status, 401, 'replaced project generation is denied');
    current = true;
    controller.abort();
    assert.equal((await post(grant.headers, { method: 'tools/list' })).status, 401, 'cancelled dialogue is denied');
    const next = mcp.open('', scope, new AbortController().signal);
    grant.close();
    next.close();
    assert.equal((await post(next.headers, { method: 'tools/list' })).status, 401, 'closed grant is denied');
  } finally { listener.close(); listener.closeAllConnections(); }
});

test('context cards select scenario, test and code independently with revalidation', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ctx-'));
  const gherkin = 'Feature: 결제\n  Background: 공통 조건\n    Given 로그인한 사용자\n  Rule: 한도\n    Background: 한도 적용 조건\n      Given 한도 조회 완료\n    @tag\n    Scenario: 한도 초과\n      Given 금액\n\n    Scenario: 정상\n      Given 다른 금액\n';
  mkdirSync(join(root, 'policies')); mkdirSync(join(root, 'src')); mkdirSync(join(root, 'tests'));
  writeFileSync(join(root, 'policies/pay.feature'), gherkin);
  writeFileSync(join(root, 'src/pay.mjs'), 'export function limit() {\n  return 1;\n}\n');
  writeFileSync(join(root, 'tests/pay.test.mjs'), "test('limit works', () => {});\n");
  writeFileSync(join(root, 'policies/implementations.json'), JSON.stringify({ version: 1, projects: { p: [{
    policySha256: hash(gherkin), policyFile: 'policies/pay.feature', scenario: '한도 초과',
    implementation: [{ path: 'src/pay.mjs', anchor: 'export function limit', lines: 3, description: '한도' }],
    checks: [{ path: 'tests/pay.test.mjs', test: 'limit works' }] }] } }));
  let current = { version: 'v1', text: gherkin };
  const source = { title: '결제', base: true, current: () => current };
  const cards = await contextCards([source], root, 'p');
  assert.deepEqual(cards.map(card => card.kind), ['policy', 'scenario', 'scenario', 'test', 'code']);
  const scope = createContextScope(cards);
  const index = scope.index();
  const scenario = index[1];
  assert.equal(index[3].parent, scenario.id);
  assert.match(index[3].summary, /registered/);
  const read = await scope.read(scenario.id);
  assert.match(read.text, /@tag\n\s+Scenario: 한도 초과/);
  assert.match(read.text, /Given 로그인한 사용자/);
  assert.match(read.text, /Given 한도 조회 완료/);
  assert.doesNotMatch(read.text, /정상/);
  assert.equal(scope.baseRead(), true);
  assert.equal((await scope.read(index[3].id, () => false)).error.includes('유효하지'), true);
  assert.match((await scope.read(index[4].id)).text, /src\/pay.mjs:1/);
  writeFileSync(join(root, 'src/pay.mjs'), 'export function limit() {\n  return 2;\n}\n');
  assert.match((await scope.read(index[4].id)).error, /바뀌었습니다/);
  assert.deepEqual(await scope.citations([index[4].id]), []);
  assert.equal((await contextCards([{ ...source, status: 'draft' }], root, 'p')).length, 1);
  assert.equal((await contextCards([source], undefined, 'p')).length, 3, 'works without a registry');
});

test('truncated source cannot satisfy a baseline read for revisions', async () => {
  const scope = createContextScope([card('정책'.repeat(2000), 'a'.repeat(64), { base: true })]);
  const result = await scope.read(scope.index()[0].id);
  assert.equal(result.truncated, true);
  assert.ok(Buffer.byteLength(result.text) <= 6000);
  assert.equal(scope.baseRead(), false);
});
