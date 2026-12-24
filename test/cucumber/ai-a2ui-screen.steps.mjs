import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { After, Given, When, Then, setDefaultTimeout } from '@cucumber/cucumber';
import { chromium } from 'playwright';
import { api, confirmationPolicy, fixture, selectFixtureModel, unusedPort, waitForServer } from './canvas-fixture.mjs';
import { hash } from '../../lib/policy.mjs';

setDefaultTimeout(45_000);

After(async function () {
  await this.browser?.close();
  await this.fixture?.close();
});

Given('프로젝트 화면 카탈로그가 authoringProtocol {string}을 선택했다', async function (protocol) {
  assert.equal(protocol, 'a2ui-1.0');
  this.fixture = await fixture('A2UI 검증', 'cucumber-a2ui', 18479, 0, undefined, { a2ui: true, policies: [confirmationPolicy] });
  this.server = this.fixture.launch(await unusedPort());
  await waitForServer(this.server, this.server.origin);
});

const frame = (world, id, proposal) => fetch(world.server.origin + world.server.project + '/frame?' +
  (proposal ? 'screen=' + id + '&proposal=' + proposal : 'html=' + id)).then(response => response.text());

const byId = (world, id) => world.page.locator('#' + id);

When('사용자가 AI 대화에서 새 화면을 요청하고 시안을 확인해 등록한다', async function () {
  this.browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  this.page = await this.browser.newPage({ viewport: { width: 1440, height: 900 } });
  this.page.setDefaultTimeout(10_000);
  this.page.on('pageerror', error => { this.pageError ??= error; });
  await this.page.goto(this.server.origin + this.server.project + '/?screen=target');
  await byId(this, 'ai-toggle').click();
  await selectFixtureModel(this.page);
  await byId(this, 'message').fill('신청 현황 화면을 만들어 주세요. 검토할 Gherkin도 함께 작성해 주세요.');
  await byId(this, 'talk-send').click();
  const preview = this.page.frameLocator('#authored-screen-preview');
  await preview.locator('#a2ui-details').waitFor();
  const { state } = await api(this.server);
  const proposal = state.screens.target.screenProposal;
  assert.ok(proposal?.spec.surface);
  assert.equal(proposal.spec.surface.createSurface.catalogId, 'urn:policy-canvas:screen:1');
  assert.equal(await preview.locator('#a2ui-details').evaluate(element => getComputedStyle(element).paddingTop), '16px');
  assert.equal(await preview.locator('.a2ui-row > p').count(), 2);
  this.proposal = proposal;
  this.preview = await frame(this, 'target', proposal.id);
  assert.equal(hash(this.preview), proposal.artifact);
  await this.page.locator('#authored-screen-policy > summary').click();
  await byId(this, 'authored-screen-source').getByText('신청 완료 상태를 표시한다', { exact: false }).waitFor();
  await byId(this, 'register-authored-screen').click();
  await byId(this, 'confirm-screen-change').click();
  await byId(this, 'open-authored-screen').waitFor();
  const registered = (await api(this.server)).state;
  const receipt = registered.screens.target.screenReceipt;
  assert.ok(receipt?.id);
  this.added = receipt.id;
  this.baseline = registered.screens[this.added].draft;
  assert.equal(this.baseline?.manifest.artifact, this.proposal.artifact);
  assert.equal(this.baseline?.source, this.proposal.policySource);
  assert.equal(registered.screens[this.added].approved, undefined);
});

Then('모델에는 A2UI 스키마와 지시가 전달되고 미리보기와 등록 화면에 같은 중첩 HTML이 표시된다', async function () {
  const request = JSON.parse(await readFile(join(this.fixture.directory, 'a2ui-request.json'), 'utf8'));
  const surface = request.schema.properties.screen.anyOf[0].properties.surface;
  assert.deepEqual(surface.properties.version.enum, ['1.0']);
  assert.ok(surface.properties.createSurface.properties.components.items.anyOf.length >= 4);
  assert.match(request.prompt, /createSurface/);
  const registered = await frame(this, this.added);
  assert.ok(registered.includes(this.preview.slice(this.preview.indexOf('<meta charset')).replace(/<\/html>$/, '')));
  assert.match(registered, /<div class="a2ui-surface"><div class="a2ui-column"><section id="a2ui-details"/);
  assert.match(registered, /<div class="a2ui-row"><p class="a2ui-text">신청 완료<\/p><p class="a2ui-text">&lt;b&gt;그대로 표시&lt;\/b&gt;<\/p><\/div>/);
  assert.doesNotMatch(registered, /<b>/);
});

Then('등록 화면을 다시 열면 섹션 여백 편집은 해당 섹션만 계산된 값으로 바꾸고 등록 기준 HTML은 그대로다', async function () {
  const { page } = this;
  const padding = element => element.evaluate(node => getComputedStyle(node).paddingTop);
  await byId(this, 'open-authored-screen').click();
  await page.waitForURL(url => url.searchParams.get('screen') === this.added);
  const board = page.frameLocator('#board-frame');
  const registeredView = board.locator('iframe[src*="html=' + this.added + '"]');
  await registeredView.contentFrame().locator('#a2ui-details').waitFor();
  await page.getByRole('button', { name: '바꿀 곳 고르기', exact: true }).click();
  const inspect = board.locator('iframe[src*="html=' + this.added + '"][data-area-inspect]');
  await inspect.waitFor();
  const inner = inspect.contentFrame();
  const section = inner.locator('#a2ui-details');
  await section.waitFor();
  assert.equal(await padding(section), '16px');
  const sibling = inner.locator('.a2ui-row');
  const siblingBefore = await sibling.evaluate(node => getComputedStyle(node).padding + '|' + node.getBoundingClientRect().height);
  await section.press('Enter');
  await page.getByRole('button', { name: '직접 수정', exact: true }).click();
  await byId(this, 'area-edit-manual').waitFor();
  await page.locator('#area-edit-appearance > summary').click();
  const edit = board.locator('iframe.inline-frame[data-area-editing]');
  await edit.waitFor();
  const editor = edit.contentFrame();
  await byId(this, 'area-edit-padding-block').fill('12');
  await byId(this, 'area-edit-padding-block').blur();
  const editedSection = editor.locator('#a2ui-details');
  await editedSection.evaluate(node => new Promise((resolve, reject) => {
    const deadline = performance.now() + 3000;
    function check() {
      if (getComputedStyle(node).paddingTop === '12px') resolve();
      else if (performance.now() >= deadline) reject(new Error('섹션 여백 시안이 12px에 도달하지 않았습니다.'));
      else requestAnimationFrame(check);
    }
    check();
  }));
  assert.equal(await padding(editedSection), '12px');
  assert.equal(await editor.locator('.a2ui-row').evaluate(node => getComputedStyle(node).padding + '|' + node.getBoundingClientRect().height), siblingBefore);
  await byId(this, 'screen-edit-apply').click();
  await byId(this, 'screen-change-policy').selectOption(confirmationPolicy.id);
  await byId(this, 'confirm-screen-change').click();
  await page.locator('#screen-edit-status').filter({ hasText: '적용됨' }).waitFor();
  // 재열기: 적용된 오버레이만 유지되고 기준 HTML과 정책 초안은 그대로다.
  await page.reload();
  const reopened = board.locator('iframe[src*="html=' + this.added + '"]');
  await reopened.waitFor();
  const section2 = reopened.contentFrame().locator('#a2ui-details');
  await section2.waitFor();
  assert.equal(await padding(section2), '12px');
  assert.equal(await reopened.contentFrame().locator('.a2ui-row').evaluate(node => getComputedStyle(node).padding + '|' + node.getBoundingClientRect().height), siblingBefore);
  const { frameEditors, state } = await api(this.server);
  const sectionRule = frameEditors.find(rule => rule.frameId === this.added && rule.selector === '#a2ui-details' && rule.property === 'padding-block');
  assert.equal(sectionRule?.artifact, this.proposal.artifact);
  assert.deepEqual(state.screens[this.added].draft, this.baseline);
  assert.equal(state.screens[this.added].approved, undefined);
  assert.equal(this.pageError, undefined);
});

When('모델이 존재하지 않는 바인딩을 포함한 화면을 반환한다', async function () {
  const first = await api(this.server, '/api/dialogue', { intent: 'chat', model: 'fixture-model', text: '신청 현황 화면을 만들어 주세요.' });
  this.before = first.screens.target.screenProposal;
  const { state } = await api(this.server);
  const bad = await fetch(this.server.origin + this.server.project + '/api/dialogue', {
    method: 'POST', headers: { Origin: this.server.origin, 'Content-Type': 'application/json', 'X-Policy-Session': (await api(this.server)).requestKey },
    body: JSON.stringify({ revision: state.revision, frameId: 'target', intent: 'chat', model: 'fixture-model', text: '잘못된 바인딩 화면' }),
  });
  this.badStatus = bad.status;
  this.badBody = await bad.text();
});

Then('요청은 거부되고 이전 시안이 그대로 남는다', async function () {
  assert.equal(this.badStatus, 422, this.badBody);
  assert.deepEqual((await api(this.server)).state.screens.target.screenProposal, this.before);
});

When('사용자가 참고 파일을 올리고 파일에서 AI 화면 시안을 요청한다', async function () {
  this.browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  this.page = await this.browser.newPage({ viewport: { width: 1440, height: 900 } });
  this.page.setDefaultTimeout(10_000);
  await this.page.goto(this.server.origin + this.server.project + '/?screen=target');
  const board = this.page.frameLocator('#board-frame');
  await board.locator('#policy-canvas-viewport').waitFor();
  await byId(this, 'canvas-file-picker').setInputFiles({
    name: '신청.md', mimeType: 'text/markdown', buffer: Buffer.from('# 신청\n\n파일 근거: 시안에 37건을 표시한다.'),
  });
  await board.locator('.canvas-file').getByRole('button', { name: '새 화면 만들기', exact: true }).click();
  await this.page.getByText('참고 파일 · 신청.md', { exact: true }).waitFor();
  await selectFixtureModel(this.page);
  const create = this.page.getByRole('button', { name: 'AI로 화면 시안 만들기', exact: true });
  if (!await create.isVisible()) await this.page.getByRole('button', { name: '펼치기', exact: true }).click();
  await create.click();
});

Then('파일 내용이 A2UI 초기 데이터와 등록 전 Gherkin에 표시된다', async function () {
  await this.page.frameLocator('#authored-screen-preview').getByText('접수 37건', { exact: true }).waitFor();
  const conversationId = new URL(this.page.url()).searchParams.get('conversation');
  const { state } = await api(this.server);
  const conversation = state.conversations[conversationId];
  assert.equal(conversation.canvasFilePurpose, 'screen');
  assert.equal(conversation.screenProposal.spec.surface.version, '1.0');
  const request = JSON.parse(await readFile(join(this.fixture.directory, 'a2ui-request.json'), 'utf8'));
  assert.match(request.prompt, /파일 근거: 시안에 37건을 표시한다/);
  assert.ok(request.schema.properties.screen.anyOf[0].properties.surface);
  await this.page.locator('#authored-screen-policy > summary').click();
  await byId(this, 'authored-screen-source').getByText('접수 37건을 표시한다', { exact: false }).waitFor();
  await byId(this, 'register-authored-screen').click();
  await byId(this, 'confirm-screen-change').click();
  await byId(this, 'open-authored-screen').waitFor();
  const registered = (await api(this.server)).state;
  const { id } = registered.conversations[conversationId].screenReceipt;
  assert.equal(registered.screens[id].draft.source, conversation.screenProposal.policySource);
  assert.equal(registered.screens[id].draft.manifest.artifact, conversation.screenProposal.artifact);
  assert.equal(registered.screens[id].approved, undefined);
});
