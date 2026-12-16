import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { fixture, unusedPort, waitForServer } from './canvas-fixture.mjs';

test('웹 근거는 텍스트 열기와 별도로 현재 대화의 스크린샷을 한 번만 읽고 실패 후 재시도한다', { timeout: 40_000 }, async t => {
  const project = await fixture('웹 근거 검증');
  t.after(() => project.close());
  const workspace = join(project.directory, '.policy-canvas', 'state', 'onboarded-projects', project.id);
  await mkdir(workspace, { recursive: true });
  const frameId = 'target';
  const ids = ['a', 'b'].map(character => 'chat-' + character.repeat(32));
  const sha256 = '3'.repeat(64);
  const url = 'https://example.test/reference';
  const at = '2026-12-01T10:30:00.000Z';
  const excerpt = '<em>서버가 기록한 근거</em>';
  const source = { kind: 'web', label: url, version: 'c'.repeat(12),
    web: { status: 'text', url, observedAt: at, deliveredBytes: Buffer.byteLength(excerpt), truncation: 'none', excerpt },
    preview: { status: 'saved', url, capturedAt: at, viewport: { width: 100, height: 100 }, sha256, bytes: 100 } };
  const conversations = Object.fromEntries(ids.map((id, index) => [id, {
    id, title: '근거 대화 ' + index, frameId, frameTitle: '대화 상세', updatedAt: at,
    history: [{ role: 'user', text: '근거 대화 ' + index }, { role: 'assistant', text: '저장된 웹 근거', sources: [source] }],
  }]));
  await writeFile(join(workspace, 'workspace.json'), JSON.stringify({ revision: 1, screens: {}, conversations }));

  const server = project.launch(await unusedPort());
  await waitForServer(server, server.origin);
  const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(7_000);
  const jpeg = await page.screenshot({ type: 'jpeg', clip: { x: 0, y: 0, width: 100, height: 100 } });
  const requests = [];
  let releaseFirst;
  const first = new Promise(resolve => { releaseFirst = resolve; });
  t.after(releaseFirst);
  await page.route('**/api/dialogue-screenshot?*', async route => {
    const request = route.request();
    const params = new URL(request.url()).searchParams;
    requests.push({ frame: params.get('frame'), id: params.get('id'), chat: params.get('conversation'),
      session: Boolean(request.headers()['x-policy-session']) });
    if (requests.length === 1) {
      await first;
      return route.fulfill({ status: 404 });
    }
    return route.fulfill({ status: 200, contentType: 'image/jpeg', body: jpeg });
  });

  const base = server.origin + server.project;
  await page.goto(base + '/?' + new URLSearchParams({ screen: frameId, panel: 'ai', conversation: ids[0] }));
  const details = page.locator('.web-screenshot');
  const screenshot = details.locator('summary');
  const webText = page.locator('.web-excerpt');
  await webText.locator('summary').press('Enter');
  assert.equal(await webText.locator('pre').textContent(), excerpt);
  assert.equal(await webText.locator('pre em').count(), 0);
  assert.equal(requests.length, 0);
  await screenshot.press('Enter');
  await details.getByRole('status').filter({ hasText: '불러오는 중' }).waitFor();
  await screenshot.press('Enter');
  await page.waitForFunction(() => !document.querySelector('.web-screenshot').open);
  await screenshot.press('Enter');
  await page.waitForFunction(() => document.querySelector('.web-screenshot').open);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  releaseFirst();
  await details.getByRole('status').filter({ hasText: '저장된 스크린샷을 찾지 못했습니다' }).waitFor();
  assert.equal(requests.length, 1);
  await details.getByRole('button', { name: '다시 불러오기' }).click();
  await page.waitForFunction(() => document.querySelector('.web-screenshot img')?.naturalWidth === 100);
  await screenshot.press('Enter');
  await page.waitForFunction(() => !document.querySelector('.web-screenshot').open);
  await screenshot.press('Enter');
  await page.waitForFunction(() => document.querySelector('.web-screenshot').open);
  assert.equal(requests.length, 2);

  await page.locator('#conversation-list-toggle').click();
  await page.locator('#conversation-list [data-conversation-id="' + ids[1] + '"]').click();
  await details.waitFor();
  assert.equal(await details.evaluate(element => element.open), false);
  await screenshot.press('Enter');
  await page.waitForFunction(() => document.querySelector('.web-screenshot img')?.naturalWidth === 100);
  assert.deepEqual(requests, [ids[0], ids[0], ids[1]].map(chat => ({ frame: frameId, id: sha256, chat, session: true })));
});
