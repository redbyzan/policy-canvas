import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { hash } from '../../lib/policy.mjs';
import { fixture, unusedPort, waitForServer } from './canvas-fixture.mjs';

test('화면 검토 파일이 일치하는 영역과 요청을 불러오고 사용자가 보낼 때까지 기다린다', { timeout: 30_000 }, async t => {
  const html = '<!doctype html><html><head><style>:root{--space-3:12px;--space-4:16px}</style></head>' +
    '<body><main><button id="review-target">수정할 버튼</button></main></body></html>';
  const project = await fixture('화면 검토 가져오기', 'canvas-review-import', undefined, 0, html);
  t.after(() => project.close());
  const server = project.launch(await unusedPort());
  await waitForServer(server, server.origin);
  const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(8_000);
  page.on('pageerror', error => t.diagnostic(error.stack));
  const requests = [];
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/api/dialogue')) requests.push(request);
  });
  const root = server.origin + server.project;
  await page.goto(root + '/?screen=target');
  await page.locator('#review-bridge-import').click();
  const dialog = page.locator('#review-bridge-dialog[open]');
  assert.equal(await dialog.locator('#review-bridge-open-screen').getAttribute('href'), server.project + '/frame?html=target');
  const upload = body => dialog.locator('#review-bridge-file').setInputFiles({
    name: 'review.json', mimeType: 'application/json', buffer: Buffer.from(body),
  });
  await upload('{');
  await dialog.getByText('review.json 파일을 읽을 수 없습니다.', { exact: true }).waitFor();
  const submit = dialog.locator('#review-bridge-load');
  assert.equal(await submit.isDisabled(), true);
  const text = '이 버튼의 여백을 늘려 주세요.';
  await upload(JSON.stringify({
    schemaVersion: '1.0.0',
    document: { contentHash: hash(html) },
    comments: [
      { number: 1, status: 'open', body: '가'.repeat(3501) },
      {
        number: 2, status: 'open', captureSource: 'dom_booster', body: text,
        elementAnchor: { cssPath: '#review-target', tagName: 'button', stableId: 'review-target', textQuote: { exact: '수정할 버튼' } },
      },
    ],
  }));
  await dialog.getByText('이 코멘트는 수정 요청 한도인 3,500자를 넘습니다.', { exact: true }).waitFor();
  assert.equal(await submit.isDisabled(), true);
  await dialog.locator('#review-bridge-comment').selectOption('1');
  assert.equal(await submit.isEnabled(), true);
  assert.equal(await submit.textContent(), '영역과 요청 불러오기');
  await submit.click();
  await dialog.waitFor({ state: 'hidden' });
  await page.locator('#ai-area-name').getByText('수정할 버튼', { exact: true }).waitFor();
  await page.waitForFunction(expected => document.querySelector('#message').value === expected, text);
  assert.deepEqual(requests, []);
});
