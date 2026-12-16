import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { api, fixture, unusedPort, waitForServer } from './canvas-fixture.mjs';

test('화면 개요의 상세 정보와 정책 이동을 유지하고 최대 섹션을 정리해 새 화면을 등록한다', { timeout: 45_000 }, async t => {
  const project = await fixture('화면 등록 회귀');
  t.after(() => project.close());
  const server = project.launch(await unusedPort());
  await waitForServer(server, server.origin);
  const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(7_000);
  const base = server.origin + server.project;
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const submitted = [];
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/api/screen-change-preview')) {
      submitted.push(request.postDataJSON());
    }
  });

  await page.goto(base + '/?screen=target');
  await page.locator('#screen-notes').getByText('대화 기록을 확인합니다.').waitFor();
  await page.locator('#screen-details summary').click();
  assert.equal(await page.locator('#screen-size').textContent(), '화면 캡처 없음 · 등록된 HTML 화면');
  assert.equal(await page.locator('#screen-version').textContent(), 'a'.repeat(9));
  await page.locator('#screen-source-paths').getByText('fixture.html', { exact: true }).waitFor();
  await page.locator('#open-policy').click();
  assert.equal(await page.locator('#tab-policy').getAttribute('aria-pressed'), 'true');

  await page.locator('#create-menu-toggle').click();
  await page.locator('#new-canvas-screen').click();
  const registration = page.locator('#new-canvas-screen-dialog[open]');
  const title = registration.getByRole('textbox', { name: '화면 이름' });
  await title.waitFor();
  assert.equal(await title.evaluate(input => document.activeElement === input), true);
  const add = registration.getByRole('button', { name: '섹션 추가' });
  const sections = registration.locator('.screen-creation-section');
  for (let index = 1; index < 6; index++) await add.click();
  assert.equal(await sections.count(), 6);
  assert.equal(await add.isDisabled(), true);
  await sections.nth(2).getByRole('button', { name: '섹션 삭제' }).click();
  assert.equal(await add.isEnabled(), true);
  assert.equal(await sections.nth(2).getByRole('textbox', { name: '섹션 제목' }).evaluate(input => document.activeElement === input), true);
  while (await sections.count() > 1) await sections.last().getByRole('button', { name: '섹션 삭제' }).click();

  await title.fill('검수용 등록 화면');
  await registration.getByRole('textbox', { name: '화면 설명' }).fill('정책 연결 상태를 확인합니다.');
  await sections.first().getByRole('textbox', { name: '섹션 제목' }).fill('등록 정보');
  await sections.first().getByRole('textbox', { name: '섹션 내용' }).fill('저장된 범위입니다.');
  const initial = (await api(server)).state.revision;
  await registration.getByRole('button', { name: '화면 등록', exact: true }).click();
  const review = page.locator('#screen-change-dialog[open]');
  await review.getByRole('heading', { name: '개발 작업 범위' }).waitFor();
  assert.deepEqual(submitted[0].input, {
    title: '검수용 등록 화면', summary: '정책 연결 상태를 확인합니다.',
    sections: [{ title: '등록 정보', content: '저장된 범위입니다.' }],
  });
  assert.match(submitted[0].screenId, /^manual-[a-f0-9]{32}$/);
  assert.equal((await api(server)).state.revision, initial);
  await review.locator('#confirm-screen-change').click();
  await page.waitForURL(url => url.searchParams.get('screen') !== 'target' && url.searchParams.has('screen'));
  const id = new URL(page.url()).searchParams.get('screen');
  const stateFile = join(project.directory, '.policy-canvas', 'state', 'onboarded-projects', project.id, 'workspace.json');
  const state = JSON.parse(await readFile(stateFile, 'utf8'));
  assert.equal(state.createdScreens[id].frame.title, '검수용 등록 화면');
  assert.deepEqual(errors, []);
});
