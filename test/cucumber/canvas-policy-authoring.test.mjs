import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { api, fixture, selectFixtureModel, unusedPort, waitForServer } from './canvas-fixture.mjs';

const title = '화자 이름 변경 정책';
const condition = '수정한 발언부터 같은 화자의 이후 발언에 표시해 주세요.';
const question = '변경한 이름은 같은 화자의 어느 발언부터 표시할까요?';

async function setup(t, initialState) {
  const project = await fixture('정책 작성 검증', undefined, undefined, 0, `<!doctype html>
    <html lang="ko"><head><meta charset="utf-8"><style>:root { --space-3: 12px; --space-4: 16px; }</style></head><body>
      <main><article id="speaker"><strong>화자 1</strong><p>회의 발언입니다.</p>
      <button type="button">이 기기 허용</button></article></main>
    </body></html>`, { policyAuthoring: true });
  t.after(() => project.close());
  if (initialState) {
    const state = join(project.directory, '.policy-canvas', 'state', 'onboarded-projects', project.id);
    await mkdir(state, { recursive: true });
    await writeFile(join(state, 'workspace.json'), JSON.stringify(initialState));
  }
  const server = project.launch(await unusedPort());
  await waitForServer(server, server.origin);
  const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1480, height: 1040 } });
  page.setDefaultTimeout(8000);
  page.on('pageerror', error => t.diagnostic(error.stack));
  return { server, page, canvas: server.origin + server.project + '/?screen=target' };
}

async function send(page, text) {
  await page.locator('#message').fill(text);
  await page.locator('#talk-send').click();
}

test('시안 확정에서 정책 작성을 시작하고 새로고침 후 답변해 검토 화면으로 이어진다', { timeout: 40_000 }, async t => {
  const { server, page, canvas } = await setup(t);
  await page.goto(canvas);
  await page.locator('#frame-empty').waitFor({ state: 'hidden' });
  const board = page.frameLocator('#board-frame');
  const row = board.frameLocator('iframe.inline-frame').locator('#speaker');
  await page.getByRole('button', { name: '바꿀 곳 고르기', exact: true }).click();
  await board.frameLocator('iframe.inline-frame').locator('#speaker[tabindex="0"]').waitFor();
  // Choose the exact element without depending on the board's initial camera animation.
  await row.evaluate(node => node.click());
  await page.locator('#canvas-message').fill('버튼 이름을 기기 승인으로 바꾸고 클릭하면 입력 시작');
  await selectFixtureModel(page, '#canvas-selection-model');
  await page.locator('#canvas-selection-send').click();
  await row.getByRole('button', { name: '기기 승인', exact: true }).waitFor();
  await page.locator('#screen-edit-apply').click();
  const confirm = page.locator('#screen-change-dialog');
  await confirm.getByRole('button', { name: '이 시안으로 정책 초안 만들기', exact: true }).click();
  const pending = page.locator('#transcript').getByText(question, { exact: true });
  await pending.waitFor();
  const initial = (await api(server)).state;
  const authoring = Object.values(initial.conversations).find(entry => entry.policyAuthoring?.pending);
  assert.ok(authoring?.policyAuthoring.snapshotDigest);
  assert.equal(authoring.policyAuthoring.designRevision, initial.screens.target.screenEdit.designRevision);
  assert.equal(authoring.policyAuthoring.selection.anchor.cssPath, '#speaker');
  assert.equal(initial.screens.target.draft, undefined);
  assert.equal(initial.screens.target.screenEdit.applied, undefined);
  const priorRequest = initial.screens.target.screenEdit.history.find(message => message.policyRequest).policyRequest;
  const reopened = await api(server, '/api/conversations', {
    policyAuthoring: true, policyRequestId: priorRequest.id, designRevision: authoring.policyAuthoring.designRevision,
  });
  assert.equal(reopened.conversationId, authoring.id);

  await page.reload();
  await pending.waitFor();
  await send(page, condition);
  await page.locator('#ai-draft').waitFor();
  await page.locator('#ai-draft-title').getByText(title, { exact: true }).waitFor();
  await page.getByText('초안 저장됨 · 승인 대기', { exact: true }).waitFor();
  const saved = (await api(server)).state;
  assert.equal(saved.screens.target.draft.title, title);
  assert.match(saved.screens.target.draft.source, /수정한 발언부터 같은 화자의 이후 발언/);
  assert.equal(saved.conversations[authoring.id].policyAuthoring.pending, undefined);
  assert.equal(saved.screens.target.approved, null);
  assert.equal(saved.screens.target.screenEdit.applied, undefined);
  assert.equal(saved.screens.target.links, undefined);

  await page.goto(canvas);
  await row.getByRole('button', { name: '기기 승인', exact: true }).waitFor();
  await board.getByRole('button', { name: '시안 대화 이어가기', exact: true }).click();
  await page.locator('#screen-edit-apply').click();
  await confirm.getByRole('button', { name: '저장된 정책 초안 열기', exact: true }).click();
  await page.locator('#ai-draft-title').getByText(title, { exact: true }).waitFor();
  assert.equal((await api(server)).state.screens.target.draft.digest, saved.screens.target.draft.digest);
});

test('정책 작성 요청에 초안 버튼이 나타나고 작성 준비 신호 없이도 초안을 열 수 있다', { timeout: 35_000 }, async t => {
  const { server, page, canvas } = await setup(t);
  await page.goto(canvas + '&panel=policy');
  await page.getByRole('button', { name: 'AI와 정책 작성', exact: true }).click();
  const action = page.locator('#talk-propose');
  await action.waitFor();
  await selectFixtureModel(page);
  await send(page, condition);
  await page.locator('#transcript').getByText('보내주신 조건을 확인했습니다.', { exact: true }).waitFor();
  await action.waitFor();
  await send(page, '정책을 만들어 주세요.');
  const inline = page.locator('#transcript').getByRole('button', { name: '정책 초안 작성', exact: true });
  await inline.waitFor();
  assert.equal((await api(server)).state.screens.target?.draft, undefined);
  await inline.click();
  await page.locator('#ai-draft-title').getByText(title, { exact: true }).waitFor();
  assert.ok((await api(server)).state.screens.target.draft);
});

test('화면 ID가 없던 보관 요청으로 정책을 시작한 뒤 독립적인 일반 정책 대화를 열 수 있다', { timeout: 30_000 }, async t => {
  const requestId = '8'.repeat(32);
  const designRevision = '6'.repeat(64);
  const artifact = 'a'.repeat(64);
  const { page, server, canvas } = await setup(t, { revision: 1, screens: { target: {
    history: [], screenEditArchive: [{ designRevision, artifact, history: [{
      role: 'assistant', text: '검토할 동작이 있습니다.',
      policyRequest: { id: requestId, text: '이전 시안의 편집 동작을 정책으로 정리해 주세요.',
        area: { artifact, label: '이전 화자 영역', section: { kind: 'section' }, anchor: { cssPath: '#speaker' } } },
    }] }],
  } } });
  await page.goto(canvas + '&panel=policy&policy-request=' + requestId);
  await page.locator('#policy-request-context').waitFor();
  await page.locator('#write-with-ai').click();
  await page.locator('#talk-propose').waitFor();
  const archived = Object.values((await api(server)).state.conversations).find(item => item.policyAuthoring?.requestId === requestId);
  assert.ok(archived.policyAuthoring.snapshotDigest);
  assert.equal(archived.policyAuthoring.selection, undefined);

  await page.goto(canvas + '&panel=policy');
  await page.locator('#write-with-ai').click();
  await page.locator('#talk-propose').waitFor();
  const conversations = Object.values((await api(server)).state.conversations);
  assert.equal(conversations.length, 2);
  assert.ok(conversations.some(item => item.policyAuthoring && !item.policyAuthoring.snapshotDigest));
});
