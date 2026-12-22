import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { api, fixture, unusedPort, waitForServer } from './cucumber/canvas-fixture.mjs';

test('moves file cards individually and moves a marquee selection together across reloads', { timeout: 35_000 }, async t => {
  const project = await fixture('카드 이동 검수', 'card-movement-fixture', undefined, 2);
  t.after(() => project.close());
  const htmlId = 'file-' + 'a'.repeat(32);
  const pngId = 'file-' + 'b'.repeat(32);
  const state = join(project.directory, '.policy-canvas', 'state', 'onboarded-projects', project.id);
  for (const id of [htmlId, pngId]) await mkdir(join(state, 'canvas-files', id), { recursive: true });
  await writeFile(join(state, 'canvas-files', htmlId, 'preview.html'), '<p>합성 검수 자료</p>');
  await writeFile(join(state, 'canvas-files', pngId, 'source.png'), Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNgYAAAAAMAASsJTYQAAAAASUVORK5CYII=', 'base64'));
  await writeFile(join(state, 'workspace.json'), JSON.stringify({ revision: 0, screens: {}, canvasFiles: {
    [htmlId]: { id: htmlId, name: '참고 자료.html', format: 'html', x: 40, y: -50, preview: 'html' },
    [pngId]: { id: pngId, name: '참고 이미지.png', format: 'png', x: 540, y: -50, preview: 'image' },
  } }));
  const server = project.launch(await unusedPort());
  await waitForServer(server, server.origin);
  const initialWorkspace = (await api(server)).state;
  const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 930 } });
  page.setDefaultTimeout(6000);
  await page.goto(server.origin + server.project + '/?screen=target');
  const board = page.frameLocator('#board-frame');
  const file = id => board.locator('[data-canvas-file-id="' + id + '"]');
  const screen = id => board.locator('.canvas-artboard[data-frame-id="' + id + '"]');
  const first = screen('frame-1');
  const second = screen('frame-2');
  const selection = board.locator('[data-batch-selected].canvas-artboard');
  const status = page.locator('#canvas-batch-status');
  const title = card => card.locator('.canvas-frame-title');
  const ready = async () => {
    await file(htmlId).locator('.canvas-file-title').waitFor();
    await board.frameLocator('[data-canvas-file-id="' + htmlId + '"] iframe').getByText('합성 검수 자료').waitFor();
  };
  const fit = async () => {
    await page.locator('#fit-menu-toggle').click();
    await page.locator('#fit-all').click();
    // Fit posts to the board and stabilizes the zoom and pan over animation frames.
    await board.locator('#canvas-world').evaluate(world => new Promise(resolve => {
      let previous = '';
      let stable = 0;
      const frame = () => {
        const transform = world.style.transform;
        stable = transform === previous ? stable + 1 : 0;
        previous = transform;
        if (stable === 5) resolve();
        else requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    }));
    await page.waitForFunction(() => {
      const doc = document.querySelector('#board-frame')?.contentDocument;
      const view = doc?.querySelector('#policy-canvas-viewport')?.getBoundingClientRect();
      const titles = [...(doc?.querySelectorAll('.canvas-frame-title') ?? [])];
      return view && titles.length === 3 && titles.every(title => {
        const bounds = title.getBoundingClientRect();
        return bounds.left >= view.left && bounds.right <= view.right && bounds.top >= view.top && bounds.bottom <= view.bottom;
      });
    });
  };
  const drag = async (from, to) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
  };
  const dragTitle = async (handle, dx, dy) => {
    const box = await handle.boundingBox();
    assert.ok(box);
    const from = { x: box.x + Math.min(16, box.width / 2), y: box.y + box.height / 2 };
    await drag(from, { x: from.x + dx, y: from.y + dy });
  };
  const positions = () => board.locator('#canvas-world').evaluate(world => {
    const box = world.getBoundingClientRect();
    const scale = Number(world.parentElement.style.getPropertyValue('--camera-zoom')) || 1;
    return Object.fromEntries([...world.querySelectorAll('.canvas-artboard, .canvas-file')].map(card => {
      const { left, top } = card.getBoundingClientRect();
      return [card.dataset.frameId ?? card.dataset.canvasFileId, [Math.round((left - box.left) / scale), Math.round((top - box.top) / scale)]];
    }));
  });
  const placements = () => board.locator('#canvas-world').evaluate(world =>
    Object.fromEntries([...world.querySelectorAll('.canvas-artboard, .canvas-file')].map(card => {
      const isFrame = card.matches('.canvas-artboard');
      const node = isFrame && card.hasAttribute('data-arranged-screen') ? card.parentElement : card;
      return [card.dataset.frameId ?? card.dataset.canvasFileId, [node.style.left, node.style.top, node.style.translate]];
    })));
  const delta = (before, after, id) => after[id].map((point, i) => point - before[id][i]);

  await ready();
  await fit();
  const original = await positions();
  await dragTitle(file(htmlId).locator('.canvas-file-title'), -68, -35);
  const afterHtml = await positions();
  assert.ok(delta(original, afterHtml, htmlId)[0] < -10);
  assert.deepEqual(delta(original, afterHtml, pngId), [0, 0]);
  assert.deepEqual(delta(original, afterHtml, 'frame-1'), [0, 0]);
  assert.equal(await board.locator('body').evaluate(() => window.getSelection()?.toString()), '');
  await dragTitle(file(pngId).locator('.canvas-file-title'), 58, -30);
  const afterFiles = await positions();
  assert.ok(delta(afterHtml, afterFiles, pngId)[0] > 10);
  assert.deepEqual(delta(afterHtml, afterFiles, htmlId), [0, 0]);
  const movedFiles = await placements();
  await page.reload();
  await ready();
  await fit();
  assert.deepEqual(await placements(), movedFiles);
  const popup = page.waitForEvent('popup');
  await file(htmlId).getByRole('link', { name: '크게 보기', exact: true }).click();
  const opened = await popup;
  await opened.getByText('합성 검수 자료').waitFor();
  await opened.close();

  for (const arranged of [false, true]) {
    if (arranged) {
      await page.locator('#auto-arrange').click();
      await board.locator('#canvas-world[data-arranged]').waitFor();
    }
    await fit();
    if (arranged) {
      const before = await positions();
      await dragTitle(file(pngId).locator('.canvas-file-title'), 30, -25);
      const after = await positions();
      assert.ok(delta(before, after, pngId)[0] > 10);
      assert.deepEqual(delta(before, after, htmlId), [0, 0]);
      assert.deepEqual(delta(before, after, 'frame-1'), [0, 0]);
      await page.locator('#batch-select-toggle').click();
      await board.locator('[data-marquee-mode]').waitFor();
    }
    const [box1, box2] = await Promise.all([first.boundingBox(), second.boundingBox()]);
    assert.ok(box1 && box2);
    if (arranged) {
      // The automatic arrangement can put the two cards in different rows.
      const mark = box => drag({ x: box.x + 10, y: box.y + 5 }, { x: box.x + 50, y: box.y + 35 });
      await mark(box1);
      await status.getByText('1개 화면 선택', { exact: true }).waitFor();
      await page.keyboard.down('Shift');
      await mark(box2);
      await page.keyboard.up('Shift');
    } else {
      await drag({ x: box2.x + 10, y: box2.y - 5 }, { x: box1.x + box1.width - 10, y: box1.y + 32 });
    }
    await status.getByText('2개 화면 선택', { exact: true }).waitFor();
    assert.deepEqual(await selection.evaluateAll(cards => cards.map(card => card.dataset.frameId)), ['frame-1', 'frame-2']);

    const before = await positions();
    await dragTitle(title(first), 48, 36);
    await status.getByText('2개 화면 선택', { exact: true }).waitFor();
    assert.ok(await page.getByRole('button', { name: '정책 확인', exact: true }).isVisible());
    assert.ok(await page.getByRole('button', { name: '개발 요청 보기', exact: true }).isVisible());
    const after = await positions();
    const movement = delta(before, after, 'frame-1');
    assert.ok(movement[0] > 10 && movement[1] > 10);
    assert.deepEqual(delta(before, after, 'frame-2'), movement);
    for (const id of ['target', htmlId, pngId]) assert.deepEqual(delta(before, after, id), [0, 0], id);
    const moved = await placements();
    await page.reload();
    await ready();
    assert.deepEqual(await placements(), moved);
  }
  assert.deepEqual((await api(server)).state, initialWorkspace);
});
