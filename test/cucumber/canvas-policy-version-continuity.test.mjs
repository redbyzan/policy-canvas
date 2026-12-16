import assert from 'node:assert/strict';
import test from 'node:test';
import { hash } from '../../lib/policy.mjs';
import { policyReadingView } from '../../lib/policy-document.mjs';
import { chromium } from 'playwright';
import { api, approve, fixture, sample, unusedPort, waitForServer } from './canvas-fixture.mjs';

const changedInput = (title, then) => ({ ...sample, title, then });
const workspaceScreen = async server => (await api(server)).state.screens.target;

test('정책 원문과 작성 화면을 사용한 뒤에도 승인 기록과 검토한 버전을 유지한다', { timeout: 45_000 }, async t => {
  const project = await fixture('정책 버전 보존');
  t.after(() => project.close());
  let server = project.launch(await unusedPort());
  await waitForServer(server, server.origin);

  const firstApproval = await approve(server);
  const firstDraft = (await workspaceScreen(server)).draft;
  const existingInput = changedInput('현재 승인된 정책', '기존 결과를 표시한다');
  const existingDraft = (await api(server, '/api/draft', { input: existingInput })).screens.target.draft;
  const { inspection } = await api(server, '/api/inspect-draft', { digest: existingDraft.digest });
  await api(server, '/api/approve', { digest: existingDraft.digest, inspection });
  const before = await workspaceScreen(server);
  assert.ok(before.approvalHistory.some(entry => entry.approved.digest === firstApproval.digest));

  const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(8_000);
  const currentPolicyUrl = () => server.origin + server.project + '/?screen=target&panel=policy';
  await page.goto(currentPolicyUrl());
  await page.locator('#open-linked-policy-document').click();
  const documentDialog = page.locator('#gherkin-document[open]');
  await documentDialog.getByText(existingInput.then, { exact: true }).waitFor();
  assert.equal(await documentDialog.getByRole('button', { name: '이 버전 승인' }).isVisible(), false);
  await documentDialog.getByRole('button', { name: '닫기', exact: true }).click();
  assert.deepEqual(await workspaceScreen(server), before);

  await page.locator('#write-manually').click();
  const editor = page.locator('#policy-editor');
  assert.equal(await editor.locator('[name="title"]').inputValue(), existingInput.title);
  await editor.locator('[name="then"]').fill('새롭게 작성한 결과를 표시한다');
  const draftSave = page.waitForResponse(response => response.url().endsWith('/api/draft'));
  await editor.getByRole('button', { name: '정책 초안 저장', exact: true }).click();
  assert.equal((await draftSave).status(), 200);
  await editor.waitFor({ state: 'hidden' });
  const authored = await workspaceScreen(server);
  assert.notEqual(authored.draft.digest, before.draft.digest);
  assert.deepEqual(authored.active.approved, before.approved);
  assert.deepEqual(authored.active.draft, before.draft);
  assert.deepEqual(authored.approvalHistory.find(entry => entry.approved.digest === firstApproval.digest).draft, firstDraft);

  await page.locator('#read-draft').click();
  await documentDialog.getByText('새롭게 작성한 결과를 표시한다', { exact: true }).waitFor();
  assert.match(await documentDialog.locator('#gherkin-approval-meta').textContent(), new RegExp(authored.draft.digest.slice(0, 12)));

  const latestInput = changedInput('동시에 수정한 최신 정책', '최신 결과를 표시한다');
  const latest = (await api(server, '/api/draft', { input: latestInput })).screens.target;
  const rejected = page.waitForResponse(response => response.url().endsWith('/api/approve'));
  await documentDialog.getByRole('button', { name: '이 버전 승인' }).click();
  assert.equal((await rejected).status(), 409);
  await documentDialog.locator('#gherkin-approval-error').waitFor();
  assert.deepEqual(await workspaceScreen(server), latest);

  await page.goto(currentPolicyUrl() + '&draft=' + authored.draft.digest);
  await page.locator('#policy-link-change').waitFor();
  assert.equal(await documentDialog.count(), 0);
  await page.locator('#current-version-link').click();
  await documentDialog.getByText(latestInput.then, { exact: true }).waitFor();
  const accepted = page.waitForResponse(response => response.url().endsWith('/api/approve'));
  await documentDialog.getByRole('button', { name: '이 버전 승인' }).click();
  assert.equal((await accepted).status(), 200);
  await documentDialog.waitFor({ state: 'hidden' });
  const after = await workspaceScreen(server);
  assert.equal(after.approved.digest, latest.draft.digest);
  assert.equal(await page.locator('#policy-approved-version').textContent(), latest.draft.digest);
  assert.equal(await page.locator('#policy-approved-at').getAttribute('datetime'), after.approved.at);
  for (const prior of latest.approvalHistory) {
    assert.deepEqual(after.approvalHistory.find(entry => entry.approved.digest === prior.approved.digest), prior);
  }

  await server.stop();
  server = project.launch(await unusedPort());
  await waitForServer(server, server.origin);
  assert.deepEqual(await workspaceScreen(server), after);
});

test('대화의 정책 원문 편집에서 입력한 줄바꿈과 정확한 정책 지문을 저장한다', { timeout: 25_000 }, async t => {
  const project = await fixture('대화 정책 원문');
  t.after(() => project.close());
  const server = project.launch(await unusedPort());
  await waitForServer(server, server.origin);
  const created = await api(server, '/api/conversations', { start: 'project-policy' });
  const conversationId = created.conversationId;
  const { frameId } = created.state.conversations[conversationId];
  const original = '# language: ko\n기능: 상세 정책\n\n' +
    '  시나리오: 연결 전\n    조건 화면이 없다\n    만일 정책을 작성한다\n    그러면 초안을 표시한다\n\n' +
    '  시나리오: 연결 후\n    조건 화면이 있다\n    만일 정책을 확인한다\n    그러면 내용을 표시한다\n';
  const stored = await api(server, '/api/conversation-workflow', { frameId, conversationId, action: 'save-policy', source: original });
  assert.equal(stored.state.conversations[conversationId].workflowPolicy.digest, hash(original));

  const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(8_000);
  await page.goto(server.origin + server.project + '/conversations?conversation=' + conversationId);
  await page.locator('#edit-workflow-policy').click();
  const editor = page.locator('#workflow-policy-input');
  assert.equal(await editor.inputValue(), original);
  const edited = original.replace('내용을 표시한다', '현재 원문을 표시한다') + '\n# 검토 메모\n';
  await editor.fill(edited);
  const saved = page.waitForResponse(response => response.url().endsWith('/api/conversation-workflow'));
  await page.locator('#save-workflow-policy').click();
  const response = await saved;
  assert.equal(response.status(), 200);
  assert.equal(response.request().postDataJSON().source, edited);
  await editor.waitFor({ state: 'hidden' });
  const { state } = await api(server);
  assert.equal(state.conversations[conversationId].workflowPolicy.source, edited);
  assert.equal(state.conversations[conversationId].workflowPolicy.digest, hash(edited));
});

test('승인 화면은 검토한 원문만 표시·복사하고 Gherkin 폴백을 보존한다', { timeout: 25_000 }, async t => {
  const project = await fixture('승인 원문 대조');
  t.after(() => project.close());
  const server = project.launch(await unusedPort());
  await waitForServer(server, server.origin);

  const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('**/policy-reader-probe', route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><html lang="ko"><button id="opener">열기</button><dialog></dialog></html>',
  }));
  await page.goto(server.origin + '/policy-reader-probe');

  const source = [
    '## 검토된 정책',
    '```gherkin\nFeature: 설명만 있는 정책\n  아직 시나리오가 없다\n```',
    '```gherkin\n구문으로 해석할 수 없는 상세\n```',
  ].join('\n\n');
  const parsed = policyReadingView(source);
  assert.ok('html' in parsed);
  await page.evaluate(async ({ source, parsed }) => {
    const { mountPolicyReader } = await import('/canvas-react/canvas.js');
    const opener = document.querySelector('#opener');
    const approval = { frameId: 'target', digest: 'a'.repeat(64), source, inspection: 'fixture' };
    window.readerProbe = { approved: [], copied: [], parsed: [] };
    const reader = mountPolicyReader({
      dialog: document.querySelector('dialog'),
      policyTab: opener,
      approvedTitle: opener,
      collapsibleSources: [],
      parsePolicy: async visibleSource => {
        window.readerProbe.parsed.push(visibleSource);
        return { document: {
          html: parsed.html + '<div data-policy-gherkin="0"></div><div data-policy-gherkin="5">서버가 렌더링한 원문</div>',
          gherkin: [{ title: '설명', description: '시나리오 없이 설명을 표시한다', sections: [] }],
        } };
      },
      copyText: async value => { window.readerProbe.copied.push(value); },
      perform: async (_message, action) => action(),
      isBusy: () => false,
      frameTitle: () => '대화 상세',
      inspectionFor: () => approval,
      canApprove: () => true,
      approve: async record => { window.readerProbe.approved.push(record); },
    });
    reader.open('검토 중', '검토하지 않은 다른 원문', opener, approval);
  }, { source, parsed });

  const dialog = page.locator('dialog[open]');
  for (const text of ['아직 시나리오가 없다', '구문으로 해석할 수 없는 상세', '시나리오 없이 설명을 표시한다', '서버가 렌더링한 원문']) {
    await dialog.getByText(text, { exact: false }).waitFor();
  }
  await dialog.getByRole('button', { name: '원문 복사' }).click();
  await dialog.getByRole('status').getByText('원문을 복사했습니다.').waitFor();
  await dialog.getByRole('button', { name: '이 버전 승인' }).click();
  await dialog.waitFor({ state: 'hidden' });
  assert.deepEqual(await page.evaluate(() => window.readerProbe), {
    approved: [{ frameId: 'target', digest: 'a'.repeat(64), source, inspection: 'fixture' }],
    copied: [source],
    parsed: [source],
  });
});
