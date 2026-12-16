import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { fixture, unusedPort, waitForServer } from './canvas-fixture.mjs';

// Characterization of the development inbox/outbox dialogs (pre-React baseline). Endpoints are routed for determinism.
const ids = ['a', 'b', 'c'].map(ch => 'dev-' + ch.repeat(32));
const [A, B, C] = ids;
const frame = { id: 'target', title: '대화 상세' };
const work = { description: '목록 정렬을 바꿉니다.', instruction: '정렬 기준 수정', scope: ['정렬 구현'], findings: [], inspected: 2 };

async function open(t) {
  const project = await fixture('개발 교환');
  t.after(() => project.close());
  const server = project.launch(await unusedPort());
  await waitForServer(server, server.origin);
  const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 930 } });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  return { page, server, errors };
}

test('개발 수신함: 직접 링크, 요청 전환, 지연된 이전 응답 무시, 경로/파일 상호 배타, 증빙 payload와 링크', { timeout: 60_000 }, async t => {
  const { page, server, errors } = await open(t);
  const list = ids.slice(0, 2).map((id, index) => ({ id, title: '요청 ' + 'AB'[index], status: 'sent' }));
  const evidence = [{ id: 'ev1', name: '결과.png', mime: 'image/png' }];
  const posts = [];
  let releaseA;
  const gate = new Promise(resolve => { releaseA = resolve; });
  t.after(releaseA);
  await page.route('**/api/development-requests**', async route => {
    const id = new URL(route.request().url()).searchParams.get('id');
    if (!id) return route.fulfill({ json: { requests: list } });
    if (id === A) await gate;
    await route.fulfill({ json: { version: id === A ? '7'.repeat(64) : '9'.repeat(64), request: { id, status: 'sent', evidence: id === B ? [] : evidence },
      brief: { change: { instruction: '지시 ' + id.at(4) }, gherkin: '시나리오 ' + id.at(4) } } });
  });
  await page.route('**/api/development-evidence', async route => {
    posts.push(route.request().postDataJSON());
    await route.fulfill({ json: { evidence: [...evidence, { id: 'ev2', name: 'added.html', mime: 'text/html' }] } });
  });
  // Direct link opens the modal for the linked request only; the response is held back.
  await page.goto(server.origin + server.project + '/?inbox=' + B);
  const dialog = page.locator('#development-inbox[open]');
  await dialog.waitFor();
  await page.locator('#development-inbox-detail:not([hidden])').waitFor();
  assert.equal(await page.locator('#development-inbox-select').inputValue(), B);
  assert.equal(await page.locator('#development-inbox-instruction').textContent(), '지시 b');
  assert.equal(await page.locator('#development-inbox-empty').isHidden(), false);
  // Switching to A (delayed) then back to B: the stale A completion must not overwrite B.
  await page.locator('#development-inbox-select').selectOption(A);
  await page.locator('#development-inbox-status', { hasText: '불러오고' }).waitFor();
  await page.locator('#development-inbox-select').selectOption(B);
  await page.locator('#development-inbox-instruction', { hasText: '지시 b' }).waitFor();
  const delayedResponse = page.waitForResponse(response => new URL(response.url()).searchParams.get('id') === A);
  releaseA();
  await (await delayedResponse).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await page.locator('#development-inbox-instruction').textContent(), '지시 b');
  assert.equal(await page.locator('#development-inbox-select').inputValue(), B);
  assert.equal(await page.locator('#development-inbox-detail').isHidden(), false);
  // Switch to A for real; evidence links are scoped to request + file.
  await page.locator('#development-inbox-select').selectOption(A);
  await page.locator('#development-inbox-files a', { hasText: '결과.png' }).waitFor();
  const href = new URL(await page.locator('#development-inbox-files a').getAttribute('href'), server.origin);
  assert.equal(href.pathname, server.project + '/development-evidence');
  assert.deepEqual([href.searchParams.get('request'), href.searchParams.get('file')], [A, 'ev1']);
  assert.equal(await page.locator('#development-inbox-files img').getAttribute('alt'), '결과.png');
  // Path and file inputs clear each other.
  await page.locator('.development-evidence-add summary').click();
  const path = page.locator('#development-evidence-path');
  const file = page.locator('#development-evidence-file');
  await path.fill('reports/evidence.html');
  await file.setInputFiles({ name: 'shot.png', mimeType: 'image/png', buffer: Buffer.from('png') });
  assert.equal(await path.inputValue(), '');
  await path.fill('reports/evidence.html');
  assert.equal(await file.evaluate(input => input.files.length), 0);
  await page.locator('#development-evidence-submit').click();
  await page.locator('#development-evidence-status', { hasText: '검수 자료를 첨부했습니다' }).waitFor();
  assert.deepEqual(posts[0], { revision: posts[0].revision, frameId: 'target', requestId: A, version: '7'.repeat(64), path: 'reports/evidence.html' });
  assert.deepEqual(await page.locator('#development-inbox-files a').allTextContents(), ['결과.png', 'added.html']);
  assert.equal(await path.inputValue(), '');
  // Uploading a file sends its base64 payload and no path.
  await file.setInputFiles({ name: 'shot.png', mimeType: 'image/png', buffer: Buffer.from('png') });
  await page.locator('#development-evidence-submit').click();
  await page.waitForFunction(() => document.querySelector('#development-evidence-submit').disabled === false);
  await page.waitForFunction(() => document.querySelector('#development-evidence-status').textContent.includes('첨부했습니다'));
  assert.deepEqual(posts[1].file, { name: 'shot.png', data: Buffer.from('png').toString('base64') });
  assert.equal(posts[1].path, undefined);
  assert.equal(posts[1].version, '7'.repeat(64));
  // Escape closes the dialog and returns focus to the project menu toggle.
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#development-inbox').open);
  assert.equal(await page.locator('#development-inbox').evaluate(el => el.open), false);
  await page.waitForFunction(() => document.activeElement.id === 'project-menu-toggle');
  assert.deepEqual(errors, []);
});

test('개발 전송함: 작업 범위 펼침이 3초 새로고침 후에도 유지되고 상태·완료만 갱신, 전송과 검토 payload', { timeout: 60_000 }, async t => {
  const { page, server, errors } = await open(t);
  const base = { screen: frame, sentAt: '2026-12-14T08:00:00Z', current: true, version: 3, change: work };
  let phase = 0;
  const sends = [];
  const reviews = [];
  const requests = () => [
    { ...base, id: A, title: '초안 요청', status: 'draft' },
    { ...base, id: B, title: '검토 요청', status: phase ? 'completed' : 'sent', canReviewApproval: true,
      completion: phase ? { commit: 'f'.repeat(40), files: ['public/a.js'] } : undefined },
    { ...base, id: C, title: '다른 화면', screen: { id: 'other', title: '다른' }, status: 'sent' },
  ];
  let outboxCalls = 0;
  await page.route('**/api/development-outbox', route => { outboxCalls++; return route.fulfill({ json: { requests: requests(), codexEnabled: true } }); });
  await page.route('**/api/screen-change-request-send', async route => {
    sends.push(route.request().postDataJSON());
    await route.fulfill({ json: { state: { revision: 1 }, request: { ...requests()[0], status: 'sent' } } });
  });
  await page.route('**/api/manual-development-approval-link', async route => {
    reviews.push(route.request().postDataJSON());
    await route.fulfill({ status: 400, json: { error: '승인 링크 거부' } });
  });
  await page.route('**/api/workspace', async route => {
    const response = await route.fetch();
    const snapshot = await response.json();
    snapshot.project.id = snapshot.activeProject;
    await route.fulfill({ response, json: snapshot });
  });
  await page.goto(server.origin + server.project + '/');
  await page.locator('#project-menu-toggle').click();
  await page.locator('#open-development-outbox').click();
  const rows = page.locator('#development-outbox-list > li');
  await rows.nth(2).waitFor();
  assert.equal(await rows.count(), 3);
  assert.deepEqual(await rows.evaluateAll(items => items.map(item => item.dataset.requestId)), ids);
  const badge = await rows.nth(1).locator('.badge').textContent();
  const review = rows.nth(1).locator('details.screen-change-outbox');
  await review.locator('summary').click();
  await review.locator('summary').focus();
  assert.match(await review.locator('.screen-notes').first().textContent(), /목록 정렬을 바꿉니다/);
  assert.equal(await review.locator('h3', { hasText: '작업지시' }).count(), 1);
  const calls = outboxCalls;
  phase = 1; // status + completion change on the server; the open row must be updated in place.
  await rows.nth(1).locator('.development-completion').waitFor({ timeout: 7000 });
  assert.ok(outboxCalls > calls);
  assert.equal(await review.evaluate(el => el.open), true);
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'SUMMARY');
  assert.equal(await rows.nth(1).locator('.development-completion code').textContent(), 'f'.repeat(40));
  assert.deepEqual(await rows.nth(1).locator('.development-completion li').allTextContents(), ['public/a.js']);
  assert.notEqual(await rows.nth(1).locator('.badge').textContent(), badge);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: server.origin });
  await review.getByRole('button', { name: '개발 승인 요청 문구 복사' }).click();
  await review.getByRole('button', { name: '복사됨', exact: true }).waitFor();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.ok(copied.includes('projectId=' + server.project.split('/').at(-1) + ', requestId=' + B));
  // Review failure shows the error in the outbox status and re-enables the button.
  await rows.nth(1).getByRole('button', { name: '개발 승인 검토' }).click();
  await page.locator('#development-outbox-status', { hasText: '승인 링크 거부' }).waitFor();
  assert.deepEqual(reviews[0], { revision: reviews[0].revision, frameId: 'target', requestId: B, version: 3 });
  assert.equal(await rows.nth(1).getByRole('button', { name: '개발 승인 검토' }).isEnabled(), true);
  // Sending a draft posts id/version, hides the button, shows feedback and moves focus to the summary.
  const draft = rows.nth(0).locator('details.screen-change-outbox');
  await draft.locator('summary').click();
  await draft.getByRole('button', { name: '개발 요청 보내기' }).click();
  await draft.locator('[role=status]', { hasText: '수신함에 보냈습니다' }).waitFor();
  assert.deepEqual(sends, [{ revision: sends[0].revision, frameId: 'target', requestId: A, version: 3, notifyCodex: false }]);
  assert.equal(await draft.getByRole('button', { name: '개발 요청 보내기' }).isHidden(), true);
  assert.equal(await page.evaluate(() => document.activeElement.textContent), '개발 작업 범위 보기');
  assert.deepEqual(errors, []);
});
