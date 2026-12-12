import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { htmlAreaEditFrame } from '../../lib/frame.mjs';

test('a nearby HTML edit retains an existing applied style on the same element', async t => {
  const applied = htmlAreaEditFrame({ selector: '#target', component: 'old-area' }, { styles: { color: 'red' } }, false);
  assert.ok(applied.includes('[data-policy-canvas-edit-target="'));
  const nearby = htmlAreaEditFrame({ selector: '#picked', component: 'near-area' }, {
    styles: {}, nearby: { '1:1': { styles: { 'padding-left': '28px' } } },
  });
  const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent('<head>' + applied + nearby + '</head><body><div>' +
    '<button id="picked">기준</button><button id="target">수정 대상</button></div></body>');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#target')).paddingLeft === '28px');
  const target = page.locator('#target');
  assert.equal(await target.getAttribute('data-policy-canvas-edit-target'), 'old-area');
  assert.equal(await target.evaluate(node => getComputedStyle(node).color), 'rgb(255, 0, 0)');
});
