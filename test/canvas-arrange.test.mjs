import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { hash } from '../lib/policy.mjs';
import { fixture, unusedPort, waitForServer } from './cucumber/canvas-fixture.mjs';

new Function(readFileSync(new URL('../apps/api/dist/board/canvas-arrange.js', import.meta.url), 'utf8'))();
const { planArrangement } = globalThis.policyCanvasArrange;
const overlaps = (a, b) => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > .25 &&
  Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > .25;
const sizes = { 'frame-1': [1000, 650], 'frame-2': [800, 500], 'frame-3': [800, 500], 'frame-4': [800, 500], 'frame-5': [1000, 650], target: [1000, 650] };

function planFor(relations) {
  const screens = Object.entries(sizes).map(([id, [width, height]]) => ({ id, width, height }));
  const files = ['a', 'b', 'c'].map(letter => ({ id: 'file-' + letter.repeat(32), width: 450, height: 380 }));
  return { screens, files, plan: planArrangement({ screens, files, relations }) };
}

const relations = {
  flows: [{ title: '회의록', steps: ['frame-1', 'frame-2', 'frame-3'] }],
  variants: [{ of: 'frame-2', frames: ['frame-4'] }],
  materials: [{ for: 'frame-2', files: ['file-' + 'a'.repeat(32)] }],
};

test('planner keeps flow order, variants and linked materials, and never overlaps', () => {
  const { screens, files, plan } = planFor(relations);
  const boxes = [...screens.map(item => ({ ...item, ...plan.frames[item.id] })), ...files.map(item => ({ ...item, ...plan.files[item.id] }))];
  assert.ok(boxes.every(box => Number.isFinite(box.x) && Number.isFinite(box.y)));
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) assert.equal(overlaps(boxes[i], boxes[j]), false, boxes[i].id + ' ' + boxes[j].id);
  assert.ok(plan.frames['frame-1'].x < plan.frames['frame-2'].x && plan.frames['frame-2'].x < plan.frames['frame-3'].x);
  assert.equal(plan.frames['frame-4'].x, plan.frames['frame-2'].x);
  assert.ok(plan.frames['frame-4'].y > plan.frames['frame-2'].y);
  assert.equal(plan.files['file-' + 'a'.repeat(32)].x, plan.frames['frame-2'].x);
  assert.ok(plan.frames['frame-5'].y > plan.frames['frame-3'].y, 'unrelated similar-titled screens stay independent');
  assert.ok(plan.labels.some(label => label.text === '독립 화면') && plan.labels.some(label => label.text === '연결되지 않은 자료'));
  assert.deepEqual(planFor(relations).plan, plan, 'same input repeats the same layout');
});

test('planner ignores unknown ids and does not infer relations from titles', () => {
  const { plan } = planFor({ flows: [{ steps: ['missing', 'frame-1'] }], variants: [{ of: 'nope', frames: ['frame-2'] }], materials: [{ for: 'x', files: ['file-zzz'] }] });
  assert.ok(plan.frames['frame-1']);
  assert.ok(plan.labels.every(label => label.text !== '회의록'));
});

test('standalone screens keep variants and linked material together', () => {
  const linked = 'file-' + 'a'.repeat(32);
  const unlinked = 'file-' + 'b'.repeat(32);
  const { plan } = planFor({
    variants: [{ of: 'target', frames: ['frame-1'] }, { of: 'frame-1', frames: ['frame-2'] }],
    materials: [{ for: 'frame-2', files: [linked] }],
  });
  assert.equal(plan.frames.target.x, plan.frames['frame-1'].x);
  assert.equal(plan.frames.target.x, plan.frames['frame-2'].x);
  assert.equal(plan.frames.target.x, plan.files[linked].x);
  assert.ok(plan.frames.target.y < plan.frames['frame-1'].y);
  assert.ok(plan.frames['frame-1'].y < plan.frames['frame-2'].y);
  assert.ok(plan.frames['frame-2'].y < plan.files[linked].y);
  assert.ok(plan.files[linked].y < plan.files[unlinked].y);
});

test('Auto Arrange button packs measured boxes, persists only layout, survives reload, and keeps manual drag', { timeout: 30_000 }, async t => {
  const project = await fixture(undefined, undefined, undefined, 5);
  let browser;
  t.after(async () => {
    await browser?.close();
    await project.close();
  });
  const build = join(project.directory, 'build');
  const boardPath = join(build, 'canvas.html');
  const manifestPath = join(build, 'project.json');
  const originalBoard = await readFile(boardPath, 'utf8');
  const sharedMember = /<div class="screen-pair">(<article[^>]+data-frame-id="frame-5"[^>]*>.*?<\/article>)<\/div>/.exec(originalBoard);
  assert.ok(sharedMember);
  const policyControl = '<button data-layout-fixture-control data-policy-id="fixture-policy" type="button" ' +
    'onclick="this.dataset.used=\'true\'">등록 정책 검토</button>';
  const importedBoard = originalBoard.replace(sharedMember[0], '')
    .replace('</article></div>', '</article>' + policyControl + sharedMember[1] + '</div>');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const boardHash = hash(importedBoard);
  await Promise.all([
    writeFile(boardPath, importedBoard),
    writeFile(manifestPath, JSON.stringify({ ...manifest, artifact: boardHash, canvas: { board: boardHash } })),
  ]);
  const fileId = 'file-' + 'a'.repeat(32);
  const loose = 'file-' + 'b'.repeat(32);
  const state = join(project.directory, '.policy-canvas', 'state', 'onboarded-projects', project.id);
  const canvasFiles = Object.fromEntries([fileId, loose].map((id, index) => [id, { id, name: '검수 ' + index + '.html', format: 'html', x: 40 + index * 500, y: 40, preview: 'html' }]));
  for (const id of [fileId, loose]) {
    await mkdir(join(state, 'canvas-files', id), { recursive: true });
    await writeFile(join(state, 'canvas-files', id, 'preview.html'), '<p>합성 자료</p>');
  }
  await writeFile(join(state, 'workspace.json'), JSON.stringify({ revision: 0, screens: {}, canvasFiles }));
  await writeFile(join(build, 'canvas-relations.json'), JSON.stringify({
    version: 1,
    flows: [{ title: '회의록', steps: ['target', 'frame-1', 'frame-2', 'frame-3'] }],
    variants: [{ of: 'frame-2', frames: ['frame-4'] }],
    materials: [{ for: 'target', files: [fileId] }],
  }));
  const server = project.launch(await unusedPort());
  await waitForServer(server, server.origin);
  const before = JSON.stringify((await (await fetch(server.origin + server.project + '/api/workspace')).json()).state);
  const profile = join(project.directory, 'browser-profile');
  const options = { viewport: { width: 1440, height: 900 } };
  browser = await chromium.launchPersistentContext(profile, { ...options, channel: 'chrome' })
    .catch(() => chromium.launchPersistentContext(profile, options));
  const [page] = browser.pages();
  page.setDefaultTimeout(8_000);
  const url = server.origin + server.project + '/?screen=frame-1';
  await page.goto(url);
  const board = page.frameLocator('#board-frame');
  const measure = () => board.locator('#canvas-world').evaluate(world => {
    const scale = parseFloat(world.closest('#policy-canvas-viewport').style.getPropertyValue('--camera-zoom')) || 1;
    const origin = world.getBoundingClientRect();
    return [...world.querySelectorAll('.canvas-artboard, .canvas-file, [data-layout-fixture-control]')].map(node => {
      const box = node.getBoundingClientRect();
      return { id: node.dataset.frameId ?? node.dataset.canvasFileId ?? 'policy-control', x: (box.left - origin.left) / scale, y: (box.top - origin.top) / scale,
        width: box.width / scale, height: box.height / scale };
    });
  });
  await board.locator('#canvas-world .canvas-file').first().waitFor();
  await page.locator('#auto-arrange').click();
  await board.locator('#canvas-world[data-arranged]').waitFor();
  await page.waitForTimeout(1200);
  const first = await measure();
  assert.equal(await board.locator('.screen-pair > .canvas-artboard[data-arranged-screen]').count(), 6);
  const assertNoOverlaps = boxes => {
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      assert.equal(overlaps(boxes[i], boxes[j]), false, JSON.stringify([boxes[i], boxes[j]]));
    }
  };
  assertNoOverlaps(first);
  const sameWithin = (actual, expected) => actual.forEach((box, i) => {
    assert.equal(box.id, expected[i].id);
    assert.ok(Math.abs(box.x - expected[i].x) <= 2 && Math.abs(box.y - expected[i].y) <= 2, box.id + ' moved');
  });
  const at = (list, id) => list.find(item => item.id === id);
  assert.ok(at(first, 'target').x < at(first, 'frame-1').x);
  assert.ok(at(first, 'frame-1').x < at(first, 'frame-2').x && at(first, 'frame-2').x < at(first, 'frame-3').x);
  assert.ok(Math.abs(at(first, 'frame-4').x - at(first, 'frame-2').x) < 2);
  assert.ok(Math.abs(at(first, fileId).x - at(first, 'target').x) < 2);
  assert.ok(at(first, 'frame-5').y > at(first, 'frame-3').y);
  assert.ok(await board.locator('[data-arrange-label]', { hasText: '연결되지 않은 자료' }).count());
  assert.ok(Math.abs(at(first, 'policy-control').x - at(first, 'target').x) < 2);
  const policy = board.getByRole('button', { name: '등록 정책 검토' });
  await policy.click();
  assert.equal(await policy.getAttribute('data-used'), 'true');
  await board.locator('[data-frame-id="target"] .frame-hit').click();
  await board.frameLocator('[data-frame-id="target"] iframe.inline-frame').getByRole('heading', { name: '대화 상세' }).waitFor();
  const opened = await measure();
  assert.ok(at(opened, 'target').width > at(first, 'target').width);
  assertNoOverlaps(opened);
  await page.locator('#auto-arrange').click();
  await page.waitForTimeout(1200);
  const arrangedWhileOpen = await measure();
  assertNoOverlaps(arrangedWhileOpen);
  sameWithin(arrangedWhileOpen.filter(box => box.id !== 'policy-control'), first.filter(box => box.id !== 'policy-control'));
  await page.reload();
  await board.locator('#canvas-world[data-arranged]').waitFor();
  await page.waitForTimeout(300);
  sameWithin(await measure(), first);
  const title = board.locator('[data-frame-id="frame-5"] .canvas-frame-title');
  const grab = await title.boundingBox();
  await page.mouse.move(grab.x + 4, grab.y + 4);
  await page.mouse.down();
  await page.mouse.move(grab.x + 60, grab.y + 60, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  const moved = await measure();
  assert.ok(at(moved, 'frame-5').x > at(first, 'frame-5').x + 10, 'manual drag moves the arranged screen');
  assert.ok(Math.abs(at(moved, 'frame-1').x - at(first, 'frame-1').x) <= 2);
  await page.reload();
  await board.locator('#canvas-world[data-arranged]').waitFor();
  await page.waitForTimeout(1200);
  assert.ok(Math.abs(at(await measure(), 'frame-5').x - at(moved, 'frame-5').x) <= 2, 'manual drag persists');
  const after = JSON.stringify((await (await fetch(server.origin + server.project + '/api/workspace')).json()).state);
  assert.equal(after, before, 'arranging writes no server state');
  assert.equal(JSON.parse(await readFile(join(project.directory, 'build', 'canvas-relations.json'), 'utf8')).version, 1);
});
