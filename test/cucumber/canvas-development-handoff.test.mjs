import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { approve, fixture, unusedPort, waitForServer } from './canvas-fixture.mjs';

// Characterization of the browser development-approval link (#token fragment) with a synthetic fixture and routed API.
const ID = 'dev-' + 'd'.repeat(32);
const TOKEN = 'synthetic-token-' + 'z9'.repeat(8);
const brief = { title: '목록 정렬 개발지시서', project: { name: '합성 프로젝트' }, repository: 'example/synthetic', build: { commit: 'c'.repeat(40) },
  change: { instruction: '정렬 기준 수정', scope: ['정렬 구현'], findings: [] }, gherkin: '기능: 정렬\n시나리오: 정렬 변경' };
const LABELS = { awaiting: '개발 승인 대기', approved: '개발 승인', declined: '반려' };

async function open(t, handler) {
  const project = await fixture('개발 승인');
  t.after(() => project.close());
  const server = project.launch(await unusedPort());
  await waitForServer(server, server.origin);
  const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 930 } });
  page.setDefaultTimeout(8000);
  const leaks = [];
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.text().includes(TOKEN)) leaks.push('console'); });
  const posts = [];
  let status = 'awaiting';
  await page.route('**/api/browser-development-decision', async route => {
    const body = route.request().postDataJSON();
    posts.push({ body, url: route.request().url() });
    await handler({ route, body, set: value => { status = value; }, get: () => status });
  });
  const url = server.origin + server.project + '/?developmentApproval=' + ID + '#token=' + TOKEN;
  return { page, posts, errors, leaks, url, server };
}

const reply = (status, extra = {}) => ({ request: { id: ID, status }, brief, version: 'v1', ...extra });
const decisionHandler = ({ route, body, set, get }) => {
  if (body.action === 'open') return route.fulfill({ json: reply(get()) });
  set(body.action);
  return route.fulfill({ json: reply(body.action) });
};

function checkPayload(posts, server, actions) {
  assert.deepEqual(posts.map(({ body }) => body.action), actions);
  for (const { body, url } of posts) {
    assert.equal(body.token, TOKEN);
    assert.equal(body.requestId, ID);
    assert.equal(typeof body.revision, 'number');
    assert.equal(url.includes(TOKEN), false, 'token must not travel in the request URL');
    assert.equal(url.startsWith(server.origin + server.project), true);
  }
  assert.equal(posts[0].body.version, undefined);
  for (const { body } of posts.slice(1)) assert.equal(body.version, 'v1');
}

for (const [action, button] of [['approved', '개발 승인'], ['declined', '반려']]) {
  test('개발 승인 링크: ' + button + ' — 조회, 버튼 게이트, 영수증/읽기 전용', { timeout: 60_000 }, async t => {
    const { page, posts, errors, leaks, url, server } = await open(t, decisionHandler);
    await page.goto(url);
    await page.locator('#development-approval-actions').waitFor();
    assert.equal(await page.locator('#development-approval-brief').textContent(), brief.title);
    assert.equal(await page.locator('#development-approval-target').textContent(), `합성 프로젝트 · example/synthetic · ${brief.build.commit}`);
    assert.equal(await page.locator('#development-approval-status').textContent(), LABELS.awaiting);
    assert.match(await page.locator('#development-approval-scope').textContent(), /정렬 기준 수정/);
    assert.equal(await page.locator('#development-approval-actions').isVisible(), true);
    assert.deepEqual(await page.locator('#development-approval-actions button:enabled').allTextContents(), ['반려', '개발 승인']);
    // The token only ever lives in the fragment; the page URL keeps it, the query carries just the request id.
    assert.equal(new URL(page.url()).hash, '#token=' + TOKEN);
    await page.locator('#development-approval-actions button', { hasText: new RegExp('^' + button + '$') }).click();
    await page.locator('#development-approval-actions').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#development-approval-status').textContent(), LABELS[action]);
    checkPayload(posts, server, ['open', action]);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'development-approval-inbox');
    // Reopening the same link after the decision is a receipt: result status shown, no decision controls.
    await page.reload();
    await page.locator('#development-approval-status', { hasText: LABELS[action] }).waitFor();
    assert.equal(await page.locator('#development-approval-actions').isHidden(), true);
    assert.equal(posts.at(-1).body.action, 'open');
    assert.equal(await page.locator('#development-approval-scope').isVisible(), true);
    assert.deepEqual(leaks, []);
    assert.deepEqual(errors, []);
  });
}

test('개발 승인 링크: 응답 지연 중 두 버튼 잠금·중복 전송 없음, 오류 후 재시도', { timeout: 60_000 }, async t => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  t.after(release);
  let attempts = 0;
  const { page, posts, errors, leaks, url, server } = await open(t, async ctx => {
    if (ctx.body.action === 'open') return ctx.route.fulfill({ json: reply('awaiting') });
    attempts++;
    if (attempts === 1) { await gate; return ctx.route.fulfill({ status: 409, json: { error: '전송함에서 현재 개발 승인 상태를 확인해 주세요.' } }); }
    ctx.set('approved');
    return ctx.route.fulfill({ json: reply('approved') });
  });
  await page.goto(url);
  const accept = page.locator('#development-approval-accept');
  const decline = page.locator('#development-approval-decline');
  await accept.waitFor();
  await accept.click();
  await page.waitForFunction(() => document.querySelector('#development-approval-accept').disabled);
  assert.equal(await decline.isDisabled(), true);
  await accept.click({ force: true, noWaitAfter: true }).catch(() => {});
  await decline.click({ force: true, noWaitAfter: true }).catch(() => {});
  assert.equal(posts.filter(({ body }) => body.action !== 'open').length, 1, 'only one decision while pending');
  release();
  // Error: message shown, controls come back, decision area remains for a retry.
  await page.locator('#development-approval-status', { hasText: '현재 개발 승인 상태를 확인' }).waitFor();
  await page.waitForFunction(() => !document.querySelector('#development-approval-accept').disabled);
  assert.equal(await page.locator('#development-approval-actions').isVisible(), true);
  assert.equal(await decline.isEnabled(), true);
  await accept.click();
  await page.locator('#development-approval-actions').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('#development-approval-status').textContent(), LABELS.approved);
  checkPayload(posts, server, ['open', 'approved', 'approved']);
  assert.deepEqual(leaks, []);
  assert.deepEqual(errors, []);
});

test('개발 승인 링크: 조회 실패 시 오류만 표시하고 결정 버튼을 열지 않음', { timeout: 60_000 }, async t => {
  const { page, posts, leaks, url } = await open(t, ({ route }) => route.fulfill({ status: 403, json: { error: '승인 링크를 확인해 주세요.' } }));
  await page.goto(url);
  await page.locator('#development-approval-status', { hasText: '승인 링크를 확인해 주세요.' }).waitFor();
  assert.equal(await page.locator('#development-approval-actions').isHidden(), true);
  assert.equal(await page.locator('#development-approval-scope').isHidden(), true);
  assert.deepEqual(posts.map(({ body }) => body.action), ['open']);
  assert.deepEqual(leaks, []);
});

test('GitHub 전달 미리보기에서 파일·검수 내용을 확인하고 버전 충돌 후 다시 확정한다', { timeout: 40_000 }, async t => {
  const { page, server, errors } = await open(t, decisionHandler);
  const { digest } = await approve(server);
  const repository = 'example/synthetic';
  const submitted = [];
  let previewCount = 0;
  await page.route('**/api/workspace', async route => {
    const response = await route.fetch();
    const snapshot = await response.json();
    snapshot.handoffEnabled = true;
    snapshot.project.offlineHandoff = { frameId: 'target' };
    snapshot.projects.find(project => project.id === snapshot.activeProject).repository = repository;
    await route.fulfill({ response, json: snapshot });
  });
  await page.route('**/api/development-request-preview', async route => {
    const response = await route.fetch();
    const data = await response.json();
    data.brief.repository = repository;
    await route.fulfill({ response, json: data });
  });
  await page.route('**/api/handoff-preview', async route => {
    const { frameId, digest: version } = route.request().postDataJSON();
    assert.deepEqual({ frameId, version }, { frameId: 'target', version: digest });
    await route.fulfill({ json: { id: 'preview-' + ++previewCount, repository, screen: { title: '대화 상세' },
      title: '정렬 정책', review: { at: '2026-12-01T10:30:00Z', observed: '파일 검수 완료' }, files: ['report.html'] } });
  });
  await page.route('**/api/handoff-submit', async route => {
    const { frameId, digest: version, id } = route.request().postDataJSON();
    submitted.push({ frameId, version, id });
    if (submitted.length === 1) return route.fulfill({ status: 409, json: { error: '전달 버전을 다시 확인해 주세요.' } });
    await route.fulfill({ json: { number: 42, url: 'https://github.com/example/synthetic/issues/42',
      folderUrl: 'https://example.invalid/folder' } });
  });
  await page.goto(server.origin + server.project + '/?screen=target&panel=policy');
  const trigger = page.locator('#send-development-request');
  await trigger.click();
  await page.locator('#development-request-channel').selectOption('github');
  await page.locator('#development-request-github').click();
  const dialog = page.locator('#handoff-dialog[open]');
  await dialog.locator('#handoff-files li').getByText('report.html').waitFor();
  await dialog.locator('#handoff-review-note').filter({ hasText: '파일 검수 완료' }).waitFor();
  await dialog.locator('#handoff-confirm').click();
  await dialog.locator('#handoff-status').filter({ hasText: '전달 버전을 다시 확인해 주세요.' }).waitFor();
  await dialog.locator('#handoff-retry').click();
  await dialog.locator('#handoff-confirm').click();
  const issue = dialog.getByRole('link', { name: '이슈 보기' });
  await issue.waitFor();
  assert.equal(await issue.getAttribute('href'), 'https://github.com/example/synthetic/issues/42');
  assert.equal(await dialog.getByRole('link', { name: '폴더 보기' }).count(), 0);
  await dialog.getByText('폴더 보기 · https://example.invalid/folder').waitFor();
  assert.deepEqual(submitted, ['preview-1', 'preview-2'].map(id => ({ frameId: 'target', version: digest, id })));
  await dialog.locator('#handoff-confirm').click();
  await page.waitForFunction(() => document.activeElement?.id === 'send-development-request');
  assert.deepEqual(errors, []);
});
