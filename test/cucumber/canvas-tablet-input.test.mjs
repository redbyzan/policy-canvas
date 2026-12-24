import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { fixture, unusedPort, waitForServer } from './canvas-fixture.mjs';

test('tablet area composer keeps focus when the keyboard reduces the canvas height', async t => {
  const project = await fixture();
  t.after(() => project.close());
  const server = project.launch(await unusedPort());
  await waitForServer(server, server.origin);
  const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 800, height: 1200 }, isMobile: true, hasTouch: true,
  });
  page.setDefaultTimeout(8_000);
  await page.goto(server.origin + server.project + '/?screen=target');
  const board = page.locator('#board-frame');
  const preview = board.contentFrame().frameLocator('iframe.inline-frame');
  const area = preview.locator('main');
  await area.evaluate(element => { element.style.minHeight = '90vh'; });
  await page.locator('#html-mode-view[aria-pressed="true"]').waitFor();
  assert.equal(await page.locator('#html-screen-mode-guide').textContent(), '버튼을 누르거나 값을 입력해 보세요.');
  await page.getByRole('button', { name: '바꿀 곳 고르기', exact: true }).tap();
  await preview.locator('main[tabindex="0"]').waitFor();
  assert.equal(await page.locator('#html-screen-mode-guide').textContent(), '바꾸고 싶은 곳을 누르면 AI에 요청할 수 있습니다.');
  await area.tap();

  const message = page.locator('#canvas-message');
  await message.tap();
  assert.equal(await message.evaluate(element => element === document.activeElement), true);
  await page.keyboard.insertText('화면');

  // A soft keyboard with interactive-widget=resizes-content resizes the layout viewport.
  await page.setViewportSize({ width: 800, height: 360 });
  await board.contentFrame().locator('#policy-canvas-viewport').evaluate(element =>
    new Promise(resolve => {
      let frames = 8;
      const settle = () => --frames ? requestAnimationFrame(settle) : resolve(element.clientHeight);
      requestAnimationFrame(settle);
    }));
  assert.equal(await message.evaluate(element => element === document.activeElement), true);
  const bounds = await message.boundingBox();
  assert.ok(bounds && bounds.y >= 0 && bounds.y + bounds.height <= 360);
  await page.keyboard.insertText(' 여백을 줄여 주세요.');
  assert.equal(await message.inputValue(), '화면 여백을 줄여 주세요.');
});
