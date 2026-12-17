import assert from 'node:assert/strict';
import { After, Given, When, Then, setDefaultTimeout } from '@cucumber/cucumber';
import { chromium } from 'playwright';
import { api, fixture, selectFixtureModel, unusedPort, waitForServer } from './canvas-fixture.mjs';

setDefaultTimeout(30_000);

async function launch(world, width = 1280) {
  world.fixture = await fixture();
  const server = world.fixture.launch(await unusedPort());
  world.server = server;
  await waitForServer(server, server.origin);
  world.root = server.origin + '/';
  world.home = server.origin + server.project + '/';
  world.browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  const context = await world.browser.newContext({ viewport: { width, height: 900 } });
  world.page = await context.newPage();
  world.page.setDefaultTimeout(8_000);
  await world.page.goto(world.home);
  await world.page.locator('#start-chooser').waitFor();
}

After(async function () {
  await this.browser?.close();
  await this.fixture?.close();
});

async function openConversations(world) {
  await world.page.waitForURL(world.home + 'conversations');
  await world.page.locator('#conversation-library-title').waitFor();
  assert.equal(await world.page.locator('#board-frame').isVisible(), false);
}

async function alignedToRight(page, id) {
  const choice = page.locator(id);
  const preview = await choice.locator('.start-preview').boundingBox();
  const button = await choice.locator('[data-start]').boundingBox();
  assert.ok(preview && button);
  assert.ok(Math.abs((preview.x + preview.width) - (button.x + button.width)) <= 1);
}

Given('기본 시작 화면이 없는 브라우저에서 프로젝트를 처음 연다', async function () {
  await launch(this);
});

When('화면 미리보기를 보고 AI 대화 목록으로 시작을 선택한다', async function () {
  const page = this.page;
  const ai = page.locator('#ai-choice');
  const canvas = page.locator('#canvas-choice');
  await ai.getByText('설정 화면 문구 정리').waitFor();
  await ai.getByText('메시지를 입력하세요').waitFor();
  await canvas.getByText('화면 목록', { exact: true }).waitFor();
  this.ai = await ai.boundingBox();
  this.canvas = await canvas.boundingBox();
  await alignedToRight(page, '#ai-choice');
  await alignedToRight(page, '#canvas-choice');
  await ai.getByRole('button').press('Enter');
});

Then('왼쪽에는 AI 대화 목록 미리보기, 오른쪽에는 캔버스 미리보기를 표시하며 두 시작 버튼은 각 영역의 오른쪽에 놓인다', function () {
  assert.equal(this.ai.y, this.canvas.y);
  assert.ok(this.ai.x + this.ai.width <= this.canvas.x);
});

Then('실제 AI 대화 목록을 전체 화면으로 열고 다음 접속에서도 AI 대화 목록을 바로 연다', async function () {
  await openConversations(this);
  const secondTab = await this.page.context().newPage();
  await secondTab.goto(this.root);
  await secondTab.waitForURL(this.root + 'conversations');
  await secondTab.locator('#conversation-library-title').waitFor();
  await secondTab.goto(this.root + 'projects');
  await secondTab.getByRole('link', { name: '프로젝트 열기' }).click();
  await secondTab.waitForURL(this.home + 'conversations');
});

Given('기본 시작 화면이 없는 좁은 화면의 브라우저에서 프로젝트를 처음 연다', async function () {
  await launch(this, 390);
});

When('캔버스로 시작한 뒤 프로젝트 설정에서 AI 대화 목록을 기본 시작 화면으로 저장한다', async function () {
  const page = this.page;
  this.ai = await page.locator('#ai-choice').boundingBox();
  this.canvas = await page.locator('#canvas-choice').boundingBox();
  this.noHorizontalScroll = await page.locator('.start-content').evaluate(node => node.scrollWidth === node.clientWidth);
  await alignedToRight(page, '#canvas-choice');
  await page.getByRole('button', { name: '캔버스로 시작' }).click();
  await page.waitForURL(this.home + 'canvas');
  await page.locator('#board-frame').waitFor();
  await page.goto(this.home);
  await page.waitForURL(this.home + 'canvas');
  await page.locator('#board-frame').waitFor();
  await page.locator('#project-menu-toggle').click();
  await page.getByRole('link', { name: '프로젝트 설정' }).click();
  assert.equal(await page.locator('#start-screen-setting').inputValue(), 'canvas');
  await page.getByLabel('이 브라우저에서 프로젝트를 열 때 표시할 화면').selectOption('conversations');
  await page.getByRole('button', { name: '시작 화면 저장' }).click();
  await page.getByText('시작 화면을 저장했습니다.', { exact: true }).waitFor();
});

Then('좁은 화면에서는 두 미리보기가 위아래로 표시되고 캔버스 선택 직후 실제 캔버스가 열린다', function () {
  assert.ok(this.ai.y + this.ai.height <= this.canvas.y);
  assert.equal(this.noHorizontalScroll, true);
});

Then('다음 프로젝트 진입 시 설정에서 저장한 AI 대화 목록을 바로 연다', async function () {
  await this.page.goto(this.home);
  await openConversations(this);
});

Given('AI 대화 목록이 기본 시작 화면이다', async function () {
  await launch(this);
  await this.page.getByRole('button', { name: 'AI 대화 목록으로 시작' }).click();
  await openConversations(this);
});

When('사용자가 캔버스로 돌아갔다가 전체 대화 목록을 다시 열고 지정 화면 링크로 이동한다', async function () {
  const page = this.page;
  await page.getByRole('link', { name: '캔버스로 돌아가기' }).click();
  await page.waitForURL(this.home + 'canvas');
  await page.locator('#board-frame').waitFor();
  await page.getByRole('button', { name: 'AI 대화', exact: true }).click();
  await page.locator('#conversation-list-toggle').click();
  await page.getByRole('link', { name: '전체 목록 열기' }).click();
  await page.locator('#conversation-library-title').waitFor();
  await page.goto(this.home + '?screen=target');
});

Then('각 링크가 가리키는 작업 화면이 열리고 프로젝트에 다시 들어가면 기본값인 AI 대화 목록이 열린다', async function () {
  await this.page.frameLocator('#board-frame').frameLocator('iframe.inline-frame')
    .getByRole('heading', { name: '대화 상세' }).waitFor();
  await this.page.goto(this.home);
  await openConversations(this);
});

Given('AI 대화 목록이 기본 시작 화면이고 캔버스에 화면 하나가 남았다', async function () {
  await launch(this);
  const page = this.page;
  await page.getByRole('button', { name: 'AI 대화 목록으로 시작' }).click();
  await openConversations(this);
  await page.getByRole('link', { name: '캔버스로 돌아가기' }).click();
  await page.waitForURL(this.home + 'canvas');
  await page.frameLocator('#board-frame').frameLocator('iframe.inline-frame')
    .getByRole('heading', { name: '대화 상세' }).waitFor();
});

When('사용자가 캔버스에서 마지막 화면을 삭제한다', async function () {
  await this.page.locator('#delete-screen').click();
  await this.page.locator('#screen-change-dialog[open]').waitFor();
  await this.page.locator('#confirm-screen-change').click();
});

Then('빈 캔버스를 계속 표시하고 다음 프로젝트 진입 시에는 기본값인 AI 대화 목록을 연다', async function () {
  const page = this.page;
  await page.locator('#frame-message').getByText('보드가 비어 있습니다.', { exact: true }).waitFor();
  assert.equal(page.url(), this.home + 'canvas');
  await page.goto(this.home);
  await openConversations(this);
});

Given(/^등록된 작업 화면이 (있는|없는) AI 대화 목록을 열었다$/, async function (screens) {
  await launch(this);
  if (screens === '없는') {
    const { version } = await api(this.server, '/api/screen-change-preview', { operation: '/api/delete-screen' });
    await api(this.server, '/api/delete-screen', { reviewVersion: version });
  }
  await this.page.getByRole('button', { name: 'AI 대화 목록으로 시작' }).click();
  await openConversations(this);
});

When('사용자가 새 대화 버튼을 누른다', async function () {
  await this.page.getByRole('button', { name: '새 대화', exact: true }).click();
});

Then('화면 선택창을 거치지 않고 빈 대화가 열리고 메시지 입력란에 초점이 간다', async function () {
  const page = this.page;
  await page.waitForURL(url => /^chat-[a-f0-9]{32}$/.test(url.searchParams.get('conversation') ?? ''));
  const url = new URL(page.url());
  assert.equal(url.searchParams.has('screen'), false);
  assert.equal(await page.locator('#conversation-library-new-dialog').count(), 0);
  await page.waitForFunction(() => document.activeElement?.id === 'message');
  assert.equal(await page.locator('#message').inputValue(), '');
  const { state } = await api(this.server);
  this.conversationId = url.searchParams.get('conversation');
  assert.deepEqual(state.conversations[this.conversationId].history, []);
  assert.equal(state.conversations[this.conversationId].projectChat, true);
});

Then('첫 메시지와 AI 응답이 새 대화에 저장되며 다시 열어도 표시된다', async function () {
  const text = '새 대화에서 보낸 첫 메시지';
  const page = this.page;
  await selectFixtureModel(page);
  await page.locator('#message').fill(text);
  const response = page.waitForResponse(result => result.url().endsWith('/api/dialogue') && result.request().method() === 'POST');
  await page.getByRole('button', { name: '보내기', exact: true }).click();
  assert.equal((await response).status(), 200);
  const { state } = await api(this.server);
  const history = state.conversations[this.conversationId].history;
  assert.deepEqual(history.map(message => message.role), ['user', 'assistant']);
  assert.equal(history[0].text, text);
  await page.reload();
  await page.locator('#transcript').getByText(text, { exact: true }).waitFor();
  await page.locator('#transcript').getByText(history[1].text, { exact: true }).waitFor();
});

Given('저장된 모델이 없는 브라우저에서 새 AI 대화를 열었다', async function () {
  await launch(this);
  await this.page.getByRole('button', { name: 'AI 대화 목록으로 시작' }).click();
  await openConversations(this);
  await this.page.getByRole('button', { name: '새 대화', exact: true }).click();
  await this.page.waitForURL(url => url.searchParams.has('conversation'));
  this.conversationId = new URL(this.page.url()).searchParams.get('conversation');
});

Then('모델을 미선택 상태로 표시하고 모델을 고를 때까지 메시지 전송을 비활성화한다', async function () {
  const page = this.page;
  await page.locator('#model-label').getByText('모델 선택', { exact: true }).waitFor();
  assert.equal(await page.locator('#model').getAttribute('value'), '');
  await page.locator('#message').fill('모델을 골라 보낼 메시지');
  assert.equal(await page.locator('#talk-send').isDisabled(), true);
  await assert.rejects(api(this.server, '/api/dialogue', {
    frameId: 'project:policy', conversationId: this.conversationId, intent: 'chat', model: '',
    dialogueId: '1'.repeat(32), text: '선택하지 않은 모델',
  }), /Codex 모델을 선택해 주세요/);
  await page.locator('#model').click();
  const option = page.locator('#model-options button').filter({ hasText: /^fixture-model$/ });
  await option.waitFor();
  assert.equal(await option.getAttribute('aria-pressed'), 'false');
  assert.equal(await page.evaluate(() => localStorage.getItem('policy-canvas.model')), null);
  await page.keyboard.press('Escape');
});

When('사용자가 목록에서 모델을 선택하고 페이지를 새로고침한다', async function () {
  await selectFixtureModel(this.page);
  await this.page.reload();
});

Then('선택한 모델을 다시 표시하며 그 모델로 메시지를 전송한다', async function () {
  const page = this.page;
  await page.locator('#model[value="fixture-model"]').waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('policy-canvas.model')), 'fixture-model');
  await page.locator('#message').fill('모델을 골라 보낼 메시지');
  const dialogue = page.waitForResponse(result => result.url().endsWith('/api/dialogue') && result.request().method() === 'POST');
  await page.locator('#talk-send').click();
  const response = await dialogue;
  assert.equal(response.status(), 200);
  assert.equal(response.request().postDataJSON().model, 'fixture-model');
  await page.locator('#transcript').getByText('정책 조건을 정리했습니다.', { exact: true }).waitFor();
  assert.equal(await page.locator('#talk-propose').isVisible(), false);
  assert.equal(await page.locator('#author-screen').isVisible(), false);
  await page.getByRole('button', { name: '정책·화면 제작', exact: true }).click();
  await page.locator('#workflow-title').getByText('사용자 스토리로 정책 시작', { exact: true }).waitFor();
});
