import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readFile, realpath } from 'node:fs/promises';
import { delimiter, dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { chromium } from 'playwright';
import { api, fixture, unusedPort, waitForServer } from './canvas-fixture.mjs';

const currentCli = fileURLToPath(new URL('../../scripts/policy-canvas.mjs', import.meta.url));
// Run after the frontend build with POLICY_CANVAS_BASELINE_SCRIPT pointing to the previous npm installation's CLI.
async function baseline(t) {
  const path = process.env.POLICY_CANVAS_BASELINE_SCRIPT;
  assert.ok(path && isAbsolute(path), 'POLICY_CANVAS_BASELINE_SCRIPT에 이전 설치본 CLI의 절대 경로를 지정하세요.');
  const cli = await realpath(path);
  assert.notEqual(cli, await realpath(currentCli), '이전 설치본과 현재 CLI는 서로 다른 경로여야 합니다.');
  for (const [label, script] of [['이전', cli], ['현재', currentCli]]) {
    const packageRoot = join(dirname(script), '..');
    const { version } = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8'));
    let frontendPath = 'apps/web/dist/canvas/canvas.js';
    let frontend;
    try {
      frontend = await readFile(join(packageRoot, frontendPath));
    } catch (error) {
      if (label !== '이전' || error.code !== 'ENOENT') throw error;
      frontendPath = 'public/app.js';
      frontend = await readFile(join(packageRoot, frontendPath));
    }
    t.diagnostic(label + ' CLI ' + script + ' (' + version + ', ' + frontendPath + ' sha256 ' +
      createHash('sha256').update(frontend).digest('hex') + ')');
  }
  return cli;
}
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/NfkAAAAASUVORK5CYII=';
const txt = text => ({ name: 'note.txt', data: Buffer.from(text).toString('base64') });

async function withCli(project, cli, check) {
  const port = await unusedPort();
  const child = spawn(process.execPath, [cli, 'dev', '--port', String(port)], {
    cwd: project.directory, env: { ...process.env, PATH: project.directory + delimiter + process.env.PATH },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { output += data; });
  const exited = once(child, 'exit');
  const server = { child, output: () => output, origin: 'http://127.0.0.1:' + port, project: '/p/' + project.id };
  try {
    await waitForServer(server, server.origin);
    return await check(server);
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
    await exited;
  }
}

async function speak(server, dialogueId, conversationId, text, attachments) {
  await api(server, '/api/dialogue', { dialogueId, model: 'fixture-model', intent: 'chat', text, attachments, conversationId });
}

async function seed(server) {
  const { conversationId: alpha } = await api(server, '/api/conversations', {});
  const { conversationId: beta } = await api(server, '/api/conversations', {});
  await speak(server, '1'.repeat(32), alpha, '알파 대화 기록', [{ name: 'dot.png', data: png }, txt('alpha-only 내용')]);
  await speak(server, '2'.repeat(32), beta, '베타 대화 기록', [txt('beta-only 내용')]);
  return { alpha, beta };
}

async function readSaved(server, project, { alpha, beta }) {
  const { state } = await api(server);
  const conversations = [state.conversations[alpha], state.conversations[beta]];
  const [image, docA] = conversations[0].history.find(message => message.attachments?.length).attachments;
  const [docB] = conversations[1].history.find(message => message.attachments?.length).attachments;
  const boardState = join(project.directory, '.policy-canvas', 'state', 'onboarded-projects', project.id, 'attachment-previews');
  const previews = await Promise.all([[alpha, image], [alpha, docA], [beta, docB]].map(async ([conversationId, entry]) => {
    const [turn, index] = entry.previewId.split('-');
    const bytes = await readFile(join(boardState, turn, index));
    return { bytes, data: await api(server, '/api/attachment-preview', { conversationId, previewId: entry.previewId }) };
  }));
  await assert.rejects(api(server, '/api/attachment-preview', { conversationId: beta, previewId: docA.previewId }), /404/);
  return { conversations, previews };
}

async function checkPreview(page, expected) {
  const trigger = page.getByRole('button', { name: 'note.txt 미리보기' });
  await trigger.press('Enter');
  const documentPreview = page.locator('#attachment-preview[open] #attachment-preview-document');
  await documentPreview.waitFor();
  assert.equal(await documentPreview.textContent(), expected);
  await page.keyboard.press('Escape');
  await page.locator('#attachment-preview').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'note.txt 미리보기');
}

async function browse(server, { alpha, beta }) {
  const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(8_000);
    const base = server.origin + server.project;
    await page.goto(base + '/conversations');
    const rows = page.locator('#conversation-library-items a');
    await rows.first().waitFor();
    await page.locator('#conversation-library-filter').fill('베타');
    await page.waitForFunction(() => document.querySelectorAll('#conversation-library-items a').length === 1);
    assert.equal(await rows.first().getAttribute('data-conversation-id'), beta);
    await rows.first().click();
    await checkPreview(page, 'beta-only 내용');

    await page.goto(base + '/?conversation=' + alpha + '&panel=ai&screen=target');
    await checkPreview(page, 'alpha-only 내용');
    await page.reload();
    await checkPreview(page, 'alpha-only 내용');
    await page.locator('#message').waitFor();
    assert.equal(await page.locator('.composer-context').isVisible(), false);
    await page.getByRole('button', { name: 'dot.png 미리보기' }).press('Enter');
    const image = page.locator('#attachment-preview-image');
    await image.waitFor();
    await page.waitForFunction(() => document.querySelector('#attachment-preview-image')?.naturalWidth === 1);
    await page.keyboard.press('Escape');
    await page.locator('#attachment-preview').waitFor({ state: 'hidden' });

    await page.locator('#attach-files').setInputFiles({ name: 'draft.txt', mimeType: 'text/plain', buffer: Buffer.from('draft') });
    await page.locator('#attachment-list').getByRole('button', { name: 'draft.txt 미리보기' }).waitFor();
    await page.getByRole('button', { name: 'draft.txt 제거' }).click();
    await page.locator('#attachment-list').waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement?.id === 'attach');
  } finally {
    await browser.close();
  }
}

for (const storage of ['JSON', 'SQLite']) {
  test(storage + '에 저장한 대화와 첨부를 다시 열어도 기록과 파일 내용이 유지된다', { timeout: 50_000 }, async t => {
    const baselineCli = await baseline(t);
    const project = await fixture('대화 회귀');
    t.after(() => project.close());
    if (storage === 'SQLite') {
      const result = spawnSync(process.execPath, [baselineCli, 'storage', 'migrate'], {
        cwd: project.directory, encoding: 'utf8', timeout: 10_000,
      });
      assert.equal(result.status, 0, result.stderr);
    }
    const { ids, before } = await withCli(project, baselineCli, async server => {
      const ids = await seed(server);
      return { ids, before: await readSaved(server, project, ids) };
    });
    await withCli(project, currentCli, async server => {
      assert.deepEqual(await readSaved(server, project, ids), before);
      await browse(server, ids);
      assert.deepEqual(await readSaved(server, project, ids), before);
    });
  });
}
