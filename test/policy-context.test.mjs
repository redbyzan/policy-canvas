import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { hash } from '../lib/policy.mjs';
import { contextCards, createContextScope, maskSecrets } from '../lib/policy-context.mjs';
import { contextServer, contextTools, createContextMcp, screenshotTool } from '../lib/policy-context-mcp.mjs';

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

const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.from('screen'), Buffer.from([0xff, 0xd9])]);
const jpegHash = createHash('sha256').update(jpeg).digest('hex');
const observed = { url: 'http://127.0.0.1:9/page', observedAt: '2026-12-11T01:02:03.000Z' };
// A web card as web-screen.mjs builds it: text-only read, one optional capture, a close hook. Counters expose lifecycle.
function webCard(text = '렌더링된 텍스트', { shot, clipped = false, version = 'e'.repeat(64) } = {}) {
  const calls = { reads: 0, captures: 0, closes: 0 };
  return { calls, kind: 'web', label: 'http://127.0.0.1:9/page', version, summary: '웹 주소',
    read: async () => { calls.reads++; return { version, text, clipped, web: { ...observed } }; },
    capture: async () => { calls.captures++; return shot ?? { status: 'captured', image: { data: jpeg.toString('base64'), mimeType: 'image/jpeg' },
      capture: { url: 'http://127.0.0.1:9/page', capturedAt: '2026-12-11T01:02:09.000Z', viewport: { width: 1280, height: 900 } } }; },
    close: () => { calls.closes++; } };
}

async function mcpClient(scope) {
  const mcp = createContextMcp('http://127.0.0.1', () => true);
  const listener = createServer((req, res) => mcp.handle(req, res).catch(() => res.end()));
  await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
  const controller = new AbortController();
  const grant = mcp.open('', scope, controller.signal);
  const rpc = async (method, params) => (await fetch('http://127.0.0.1:' + listener.address().port, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...grant.headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }));
  const call = async (name, args) => (await (await rpc('tools/call', { name, arguments: args })).json()).result;
  return { grant, rpc, call, controller, stop() { grant.close(); listener.close(); listener.closeAllConnections(); } };
}

test('the screenshot tool exists only for a web scope; non-web scopes keep the exact two-tool allowlist', async () => {
  const plain = createContextScope([card('본문')]);
  const web = createContextScope([webCard()]);
  assert.equal(plain.visual, false);
  assert.equal(web.visual, true);
  for (const [scope, expected] of [[plain, contextTools], [web, [...contextTools, screenshotTool]]]) {
    const client = await mcpClient(scope);
    try {
      assert.deepEqual(client.grant.tools, expected);
      const { tools } = (await (await client.rpc('tools/list', {})).json()).result;
      assert.deepEqual(tools.map(tool => tool.name), expected);
      if (scope === plain) assert.match(JSON.stringify(await client.call(screenshotTool, { id: 'a'.repeat(18), reason: 'visual_appearance' })), /Unknown tool|not found|error/i);
    } finally { client.stop(); }
  }
});

test('only the first eligible web record gets the screenshot slot and its observed address bounds the image evidence', async () => {
  const first = webCard('첫 화면');
  const second = webCard('다른 화면');
  const scope = createContextScope([first, second]);
  const [selected, other] = scope.index();
  assert.equal(selected.screenshotEligible, true);
  assert.equal(other.screenshotEligible, undefined);
  assert.equal((await scope.read(other.id)).web.screenshotEligible, false);
  assert.match((await scope.capture(other.id, 'visual_appearance')).error, /웹 화면이 아닙니다/);
  assert.equal(second.calls.captures, 0);
  assert.equal((await scope.read(selected.id)).web.screenshotEligible, true);
  assert.equal((await scope.capture(selected.id, 'visual_appearance')).status, 'captured');

  const moved = webCard('같은 주소가 필요한 화면', { shot: { status: 'captured',
    image: { data: jpeg.toString('base64'), mimeType: 'image/jpeg' },
    capture: { url: 'http://127.0.0.1:9/different', capturedAt: observed.observedAt, viewport: { width: 1, height: 1 } } } });
  const movedScope = createContextScope([moved]);
  const [{ id }] = movedScope.index();
  await movedScope.read(id);
  assert.equal((await movedScope.capture(id, 'visual_appearance')).status, 'failed');
  assert.equal((await movedScope.citations([id]))[0].preview, undefined);
});

test('a web read is text only; an image block exists only from the gated screenshot tool, once, with exact bytes', async () => {
  const web = webCard('가격은 1,000원입니다.\ntoken = abcd1234efgh');
  const scope = createContextScope([web, card('정책 본문')]);
  const [webEntry, policyEntry] = scope.index();
  const client = await mcpClient(scope);
  // A stray url argument is dropped by the schema: a request can never choose what is captured.
  const shoot = (args = {}) => client.call(screenshotTool, { id: webEntry.id, reason: 'visual_appearance', url: 'https://evil.test/', ...args });
  try {
    // Nothing visual is possible before a successful text read, and rejected calls consume nothing.
    assert.equal((await shoot()).isError, true);
    const read = await client.call('policy_context_read', { ids: [webEntry.id] });
    assert.deepEqual(read.content.map(part => part.type), ['text'], 'a read never carries an image block');
    const [body] = JSON.parse(read.content[0].text);
    assert.equal(web.calls.captures, 0);
    assert.equal(body.text, '가격은 1,000원입니다.\ntoken: [가림]');
    assert.deepEqual(body.web, { finalUrl: observed.url, observedAt: observed.observedAt, bodyStatus: 'text', deliveredBytes: Buffer.byteLength(body.text),
      truncation: 'none', screenshotEligible: true });
    assert.equal('image' in body, false);
    // Malformed, unlisted, non-web ids and unapproved reasons are rejected without using the one attempt.
    for (const args of [{ id: 'zz' }, { id: 'f'.repeat(18) }, { id: policyEntry.id }, { reason: 'because' }, { reason: undefined }]) {
      const result = await client.call(screenshotTool, { id: webEntry.id, reason: 'visual_appearance', ...args });
      assert.equal(result.isError, true, JSON.stringify(args));
      assert.ok(result.content.every(part => part.type === 'text'));
    }
    assert.equal(web.calls.captures, 0);
    const shot = await shoot({ reason: 'text_missing_or_insufficient' });
    assert.deepEqual(shot.content.map(part => part.type), ['text', 'image']);
    assert.equal(shot.content[1].mimeType, 'image/jpeg');
    assert.equal(Buffer.from(shot.content[1].data, 'base64').equals(jpeg), true);
    const summary = JSON.parse(shot.content[0].text);
    assert.equal(summary.status, 'captured');
    assert.equal(summary.capturedAt, '2026-12-11T01:02:09.000Z');
    assert.equal('data' in summary || JSON.stringify(summary).includes(jpeg.toString('base64')), false);
    // A repeat, even with a valid id and reason, cannot reach the page again.
    const again = await shoot();
    assert.equal(again.isError, true);
    assert.equal(web.calls.captures, 1);
    // Citation carries the exact text and the exact image hash; the bytes stay server-side.
    const [cited] = await scope.citations([webEntry.id, policyEntry.id]);
    assert.deepEqual(cited.web, { url: observed.url, observedAt: observed.observedAt, status: 'text', deliveredBytes: Buffer.byteLength(body.text),
      truncation: 'none', excerpt: body.text });
    assert.deepEqual(cited.preview, { sha256: jpegHash, bytes: jpeg.length, url: 'http://127.0.0.1:9/page',
      capturedAt: '2026-12-11T01:02:09.000Z', viewport: { width: 1280, height: 900 } });
    assert.deepEqual(scope.screenshot(cited), jpeg);
    assert.ok(!JSON.stringify(cited).includes(jpeg.toString('base64')));
    // Ending the grant closes the page session and the grant itself.
    assert.equal(web.calls.closes, 0);
    client.grant.close();
    assert.equal(web.calls.closes, 1);
    assert.equal((await client.rpc('tools/list', {})).status, 401);
  } finally { client.stop(); }
});

test('screenshot failures, unread, uncited, closed and cancelled cases never create image evidence', async () => {
  // Unread or failed text read: not eligible, and the attempt is not consumed.
  const failing = { ...webCard(), read: async () => ({ error: '열지 못했습니다' }) };
  const scope = createContextScope([failing]);
  const { id } = scope.index()[0];
  assert.match((await scope.capture(id, 'visual_appearance')).error, /텍스트를 성공적으로 읽어야/);
  assert.match((await scope.read(id)).error, /열지 못했습니다/);
  assert.match((await scope.capture(id, 'visual_appearance')).error, /텍스트를 성공적으로 읽어야/);
  assert.equal(failing.capture === undefined, false);
  // A failed capture keeps the text citation without a preview and consumes the single attempt.
  const web = webCard('본문', { shot: { status: 'timeout', message: '스크린샷 시간이 초과되었습니다.' } });
  const second = createContextScope([web]);
  const webId = second.index()[0].id;
  await second.read(webId);
  const failed = await second.capture(webId, 'visual_appearance');
  assert.equal(failed.status, 'timeout');
  assert.match((await second.capture(webId, 'visual_appearance')).error, /이미 한 번/);
  assert.equal(web.calls.captures, 1);
  const [text] = await second.citations([webId]);
  assert.equal(text.web.excerpt, '본문');
  assert.equal(text.preview, undefined, 'text survives a screenshot failure');
  // A non-JPEG answer from the card is not evidence either.
  const bad = webCard('본문', { shot: { status: 'captured', image: { data: Buffer.from('<html>').toString('base64'), mimeType: 'image/jpeg' },
    capture: { url: observed.url, capturedAt: observed.observedAt, viewport: { width: 1, height: 1 } } } });
  const third = createContextScope([bad]);
  await third.read(third.index()[0].id);
  assert.equal((await third.capture(third.index()[0].id, 'visual_appearance')).status, 'failed');
  assert.equal((await third.citations([third.index()[0].id]))[0].preview, undefined);
  // An image that was taken but never cited is not persisted: citations only list ids the answer named.
  const fourth = createContextScope([webCard()]);
  const fourthId = fourth.index()[0].id;
  await fourth.read(fourthId);
  assert.equal((await fourth.capture(fourthId, 'visual_appearance')).status, 'captured');
  assert.deepEqual(await fourth.citations([]), []);
  // Cancelled during the capture: nothing is staged and the closed scope refuses further work.
  const slow = webCard();
  let live = true;
  slow.capture = async () => { live = false; return webCard().capture(); };
  const fifth = createContextScope([slow]);
  const fifthId = fifth.index()[0].id;
  await fifth.read(fifthId);
  assert.match((await fifth.capture(fifthId, 'visual_appearance', () => live)).error, /유효하지/);
  assert.equal((await fifth.citations([fifthId]))[0].preview, undefined);
  fifth.close();
  assert.equal(slow.calls.closes, 1);
  assert.match((await fifth.read(fifthId)).error, /유효하지/);
});

test('model text and stored excerpt are the same string for every truncation case, empty pages have no excerpt', async () => {
  const stored = async (text, { clipped = false, before = [] } = {}) => {
    const scope = createContextScope([...before.map(size => card('정'.repeat(size / 3))), webCard(text, { clipped })]);
    const index = scope.index();
    for (const entry of index.slice(0, -1)) await scope.read(entry.id);
    const id = index.at(-1).id;
    const read = await scope.read(id);
    const [citation] = await scope.citations([id]);
    return { read, citation };
  };
  const plain = await stored('짧은 글');
  assert.equal(plain.read.text, plain.citation.web.excerpt);
  assert.equal(plain.citation.web.truncation, 'none');
  const long = await stored('가'.repeat(5000));
  assert.ok(Buffer.byteLength(long.read.text) <= 6000);
  assert.equal(Buffer.from(long.read.text).equals(Buffer.from(long.citation.web.excerpt)), true);
  assert.equal(long.citation.web.deliveredBytes, Buffer.byteLength(long.read.text));
  assert.equal(long.citation.web.truncation, 'per_source');
  assert.equal(long.read.truncated, true);
  const renderer = await stored('짧은 글', { clipped: true });
  assert.equal(renderer.citation.web.truncation, 'per_source', 'renderer-side clipping counts as per_source');
  const small = await stored('나'.repeat(2000), { before: [6000, 6000, 6000, 5100] });
  assert.equal(small.citation.web.truncation, 'batch_total');
  assert.equal(small.read.text, small.citation.web.excerpt);
  assert.ok(small.citation.web.deliveredBytes <= 900);
  // Credential-shaped text is masked before it is clipped, so a secret cannot straddle the cut.
  const secret = await stored('가'.repeat(1990) + ' password = hunter2hunter2 ' + '가'.repeat(900));
  assert.ok(!secret.read.text.includes('hunter2'));
  assert.equal(secret.read.text, secret.citation.web.excerpt);
  // No readable body: an explicit status, no fabricated excerpt, still eligible for a visual attempt.
  const empty = createContextScope([webCard('   \n')]);
  const id = empty.index()[0].id;
  const result = await empty.read(id);
  assert.equal(result.text, '');
  assert.equal(result.web.bodyStatus, 'empty');
  const [citation] = await empty.citations([id]);
  assert.deepEqual(citation.web, { ...observed, url: observed.url, status: 'empty', deliveredBytes: 0, truncation: 'none' });
  assert.equal('excerpt' in citation.web, false);
  assert.equal((await empty.capture(id, 'text_missing_or_insufficient')).status, 'captured');
  // Metadata the server cannot vouch for makes the whole read fail instead of being shown.
  for (const web of [undefined, { url: 'https://u:p@example.com/', observedAt: observed.observedAt }, { url: 'https://example.com/?q=1', observedAt: observed.observedAt },
    { url: observed.url, observedAt: 'yesterday' }]) {
    const bad = createContextScope([{ ...webCard(), read: async () => ({ version: 'e'.repeat(64), text: '글', web }) }]);
    assert.match((await bad.read(bad.index()[0].id)).error, /웹 화면 정보/);
  }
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
