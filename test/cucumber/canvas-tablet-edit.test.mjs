import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { fixture, selectFixtureModel, unusedPort, waitForServer } from './canvas-fixture.mjs';

const html = `<!doctype html><html><head><style>
  :root { --space-3: 12px; --space-4: 16px; }
  #action-row { display: flex; gap: 12px; }
  body { margin: 0; padding: 40px; }
</style></head><body>
  <main>
    <h1>기기 권한</h1>
    <div><section><div id="action-row"><button>이 기기 허용</button><button>Studio에서 확인</button><button>거절</button></div></section></div>
    <footer><button>다시 확인</button></footer>
  </main>
</body></html>`;

async function settle(locator) {
  await locator.evaluate(() => new Promise(resolve => {
    let frames = 6;
    const step = () => --frames ? requestAnimationFrame(step) : resolve();
    requestAnimationFrame(step);
  }));
}

async function swipe(touch, x, y, dx, dy) {
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (const fraction of [.25, .5, .75, 1]) {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx * fraction, y: y + dy * fraction }] });
  }
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

async function tapFrameElement(page, frame, element) {
  const point = await element.evaluate(node => {
    const { x, y, width, height } = node.getBoundingClientRect();
    return { x: (x + width / 2) / innerWidth, y: (y + height / 2) / innerHeight };
  });
  const box = await frame.boundingBox();
  await page.touchscreen.tap(Math.round(box.x + point.x * box.width), Math.round(box.y + point.y * box.height));
}

test('tablet can pan the canvas and use nearby buttons in the larger AI edit panel', async t => {
  const project = await fixture(undefined, undefined, undefined, 0, html);
  t.after(() => project.close());
  const server = project.launch(await unusedPort());
  await waitForServer(server, server.origin);
  const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 800, height: 1100 }, isMobile: true, hasTouch: true });
  page.on('pageerror', error => t.diagnostic(error.stack));
  page.setDefaultTimeout(8_000);
  const url = server.origin + server.project + '/?screen=target';
  await page.goto(url);
  const board = page.frameLocator('#board-frame');
  const world = board.locator('#canvas-world');
  const change = () => world.evaluate(node => {
    const matrix = new DOMMatrixReadOnly(getComputedStyle(node).transform);
    return { x: matrix.e, y: matrix.f, scale: matrix.a };
  });
  const live = board.locator('iframe.inline-frame');
  await live.waitFor();
  await settle(world);
  const touch = await page.context().newCDPSession(page);
  const viewport = await board.locator('#policy-canvas-viewport').boundingBox();
  const before = await change();
  await swipe(touch, viewport.x + 12, viewport.y + 24, 56, 36);
  await settle(world);
  const background = await change();
  assert.ok(Math.abs(background.x - before.x - 56) < 2 && Math.abs(background.y - before.y - 36) < 2);
  const frame = await live.boundingBox();
  await swipe(touch, frame.x + frame.width * .5, frame.y + frame.height * .4, -84, 44);
  await settle(world);
  const embedded = await change();
  assert.ok(Math.abs(embedded.x - background.x + 84) < 2 && Math.abs(embedded.y - background.y - 44) < 2);
  assert.equal(embedded.scale, before.scale);
  assert.equal(await page.locator('#canvas-selection').isVisible(), false);

  await page.reload();
  await live.waitFor();
  await settle(world);
  await page.getByRole('button', { name: '바꿀 곳 고르기', exact: true }).tap();
  const inspect = board.locator('iframe.inline-frame[data-area-inspect]');
  await inspect.waitFor();
  await settle(world);
  await tapFrameElement(page, inspect, inspect.contentFrame().locator('footer'));
  await page.getByRole('button', { name: '직접 수정', exact: true }).tap();
  const modes = page.locator('.composer-context #area-edit-modes');
  const area = page.locator('.composer-context #ai-area-name');
  const undo = page.locator('.inspector-actions #area-edit-undo');
  const redo = page.locator('.inspector-actions #area-edit-redo');
  const parent = page.locator('.inspector-actions #area-edit-parent');
  const close = page.locator('.inspector-actions #properties-close');
  await modes.waitFor();
  assert.equal(await area.textContent(), '하단 영역');
  assert.ok((await undo.boundingBox()).x < (await redo.boundingBox()).x);
  assert.ok((await redo.boundingBox()).x < (await parent.boundingBox()).x);
  assert.ok((await parent.boundingBox()).x < (await close.boundingBox()).x);
  assert.equal(await modes.locator('#area-edit-manual').getAttribute('aria-pressed'), 'true');
  const edit = board.locator('iframe.inline-frame[data-area-editing]');
  await edit.waitFor();
  const editFrame = edit.contentFrame();
  await page.locator('#area-edit-appearance > summary').tap();
  const padding = page.locator('#area-edit-padding-inline');
  const editDocument = await (await edit.elementHandle()).contentFrame();
  const originalPadding = await editDocument.locator('footer').evaluate(node => getComputedStyle(node).paddingInlineStart);
  const waitForPadding = value => editDocument.waitForFunction(expected =>
    getComputedStyle(document.querySelector('footer')).paddingInlineStart === expected, value);
  const savedPreview = page.waitForResponse(response => response.ok() && response.url().endsWith('/api/screen-edit') &&
    response.request().postDataJSON()?.action === 'preview');
  await padding.fill('20');
  await padding.blur();
  await waitForPadding('20px');
  await savedPreview;
  const recovered = await browser.newPage();
  await recovered.goto(url);
  const recoveredFrame = recovered.frameLocator('#board-frame').frameLocator('iframe.inline-frame');
  const recoveredFooter = recoveredFrame.locator('footer[data-policy-canvas-draft-area]');
  await recoveredFooter.waitFor();
  assert.equal(await recoveredFooter.evaluate(node => getComputedStyle(node).paddingInlineStart), '20px');
  await recovered.getByRole('button', { name: '수정 이어가기', exact: true }).click();
  await recovered.locator('#area-edit-manual[aria-pressed="true"]').waitFor();
  await recovered.close();
  await page.locator('#edit-screen').tap();
  await live.locator('xpath=self::*[not(@data-area-editing)]').waitFor();
  await waitForPadding('20px');
  await page.locator('#resume-screen-edit').tap();
  await edit.waitFor();
  await undo.tap();
  await waitForPadding(originalPadding);
  await redo.tap();
  await waitForPadding('20px');
  await undo.tap();
  await waitForPadding(originalPadding);

  await modes.locator('#area-edit-ai').tap();
  assert.equal(await modes.locator('#area-edit-ai').getAttribute('aria-pressed'), 'true');
  assert.equal(await area.textContent(), '하단 영역');
  const message = page.locator('#message');
  const inspector = page.locator('#inspector');
  const panel = await inspector.boundingBox();
  const workspace = await page.locator('.workspace').boundingBox();
  assert.ok(panel.height >= workspace.height * .69);
  await selectFixtureModel(page);

  async function send(text, reply) {
    await message.tap();
    await page.keyboard.insertText(text);
    await page.locator('#talk-send').tap();
    await page.locator('#history').getByText(reply, { exact: true }).waitFor();
  }
  await send('거절을 이 기기 허용 옆으로 이동', '두 버튼을 나란히 놓았습니다.');
  const row = editFrame.locator('#action-row');
  await row.locator('button:nth-child(2)').filter({ hasText: '거절' }).waitFor();
  await send('이 기기 허용 버튼 문구 바꿔줘', '기기 버튼의 문구를 바꿨습니다.');
  await row.getByRole('button', { name: '기기 승인', exact: true }).waitFor();
  assert.deepEqual(await row.locator('button').allTextContents(), ['기기 승인', '거절', 'Studio에서 확인']);
  assert.equal(await page.locator('#screen-edit-apply').isVisible(), true);
  await page.locator('#screen-edit-compare').tap();
  await row.getByRole('button', { name: '이 기기 허용', exact: true }).waitFor();
  assert.deepEqual(await row.locator('button').allTextContents(), ['이 기기 허용', 'Studio에서 확인', '거절']);

  await page.setViewportSize({ width: 800, height: 480 });
  assert.equal(await page.locator('.canvas').evaluate(node => node.clientHeight), 0);
  assert.ok((await message.boundingBox()).y < 480);
  await page.setViewportSize({ width: 1200, height: 800 });
  assert.equal((await page.locator('.canvas').boundingBox()).height, (await inspector.boundingBox()).height);
  await parent.tap();
  await page.waitForFunction(() => document.querySelector('#ai-area-name').textContent === '기기 권한');
});
