import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { After, Given, When, Then, setDefaultTimeout } from '@cucumber/cucumber';
import { chromium } from 'playwright';
import { documentDraftFrom, hash } from '../../lib/policy.mjs';
import { api, approve, fixture, sample, unusedPort, waitForServer } from './canvas-fixture.mjs';

setDefaultTimeout(40_000);
const width = process.env.POLICY_CANVAS_UX_VIEWPORT === 'compact' ? 390 : 1440;
const at = '2026-12-01T10:30:00.000Z';
const newer = '2026-12-01T11:30:00.000Z';
const chatId = digit => 'chat-' + digit.repeat(32);
const requestId = digit => 'dev-' + digit.repeat(32);
const conversation = (id, frameId, frameTitle, text, updatedAt = at) => ({
  id, frameId, frameTitle, updatedAt, history: [
    { role: 'user', text, createdAt: at }, { role: 'assistant', text: '저장된 답변', createdAt: at },
  ],
});

After(async function () {
  await this.browser?.close();
  await Promise.all((this.projects ?? []).map(project => project.close()));
});

async function setup(world, { extra = 0, seed } = {}) {
  const port = await unusedPort();
  world.project = await fixture('P1 검증 프로젝트', 'ux-p1-test', port, extra);
  (world.projects ??= []).push(world.project);
  if (seed) {
    const build = join(world.project.directory, 'build');
    const project = JSON.parse(await readFile(join(build, 'project.json'), 'utf8'));
    const board = await readFile(join(build, 'canvas.html'), 'utf8');
    const catalog = JSON.parse(/id="policy-canvas-data">([^<]*)<\/script>/.exec(board)[1]);
    const frames = Object.fromEntries(catalog.frames.map(frame => [frame.id, frame]));
    const state = { revision: 1, screens: {}, conversations: {}, developmentRequests: {}, developmentRequestHistory: {} };
    function policy(frameId, approved = false, title = sample.title) {
      const draft = documentDraftFrom({ ...sample, title }, project, frames[frameId]);
      return { history: [], draft, ...(approved && { approved: { digest: draft.digest, at } }) };
    }
    function delivery(id, frameId, record, fields = {}) {
      const { draft } = record;
      const { title, device, surface, notes } = frames[frameId];
      const brief = { formatVersion: 1, project: { id: world.project.id, name: world.project.name }, title: draft.title,
        repository: null, screen: { id: frameId, title, device, surface, notes },
        build: { commit: draft.manifest.commit, artifact: draft.manifest.artifact },
        gherkin: draft.source, digest: draft.digest, sourceSha256: hash(draft.source),
        approvedAt: record.approved?.at, prototype: { interaction: draft.manifest.interaction, linkedPolicies: [] } };
      return { id, brief, version: hash(JSON.stringify(brief)), sentAt: at, ...fields };
    }
    seed({ state, policy, delivery });
    const directory = join(world.project.directory, '.policy-canvas', 'state', 'onboarded-projects', world.project.id);
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, 'workspace.json'), JSON.stringify(state));
  }
  world.server = world.project.launch(port);
  await waitForServer(world.server, world.server.origin);
  world.origin = world.server.origin + world.server.project;
  world.browser ??= await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  world.page = await world.browser.newPage({ viewport: { width, height: 900 }, acceptDownloads: true });
  world.page.setDefaultTimeout(8_000);
}

const work = (world, suffix = '') => world.page.goto(world.origin + '/work' + suffix);
const board = page => page.frameLocator('#board-frame');
const section = (page, id) => page.locator('#' + id);
const listEntries = (page, id) => section(page, id).locator('.work-item');
const query = value => '?' + new URLSearchParams(value);

async function canvas(world, search = '') {
  await world.page.goto(world.origin + (search ? '/' + search : '/canvas'));
  await world.page.locator('#frame-empty').waitFor({ state: 'hidden' });
}
async function chooseScreen(page, name) {
  await page.getByRole('button', { name: '화면 목록', exact: true }).click();
  await board(page).locator('.choice-list-button').filter({ hasText: name }).click();
}
async function requests(world) {
  const response = await world.page.request.get(world.origin + '/api/project-work');
  assert.equal(response.status(), 200);
  return response.json();
}

Given('프로젝트와 마지막으로 선택한 유효한 화면이 저장돼 있다', async function () {
  await setup(this, { extra: 1 });
  await canvas(this);
  await chooseScreen(this.page, '제품 화면 1');
  await this.page.waitForFunction(() => localStorage.getItem('policy-canvas.screen.ux-p1-test') === 'frame-1');
});
When('사용자가 프로젝트 작업을 연다', async function () {
  if (new URL(this.page.url()).pathname.endsWith('/ux-p1-test/')) {
    await this.page.getByRole('link', { name: '프로젝트 작업', exact: true }).click();
  } else await work(this);
});
Then('현재 프로젝트의 이어하기, 검토 대기, 개발 요청과 캔버스 바로가기를 표시한다', async function () {
  for (const title of ['이어하기', '검토 대기', '개발 요청']) await this.page.getByRole('heading', { name: title, exact: true }).waitFor();
  await this.page.getByRole('link', { name: '캔버스 열기', exact: true }).waitFor();
});
When('사용자가 캔버스 바로가기를 연다', async function () {
  await this.page.getByRole('link', { name: '캔버스 열기', exact: true }).click();
});
Then('해당 프로젝트의 마지막 화면을 복원한다', async function () {
  await board(this.page).locator('[data-frame-id="frame-1"][data-workspace-selected]').waitFor();
});

Given('화면, 대화 또는 정책 버전을 지정한 유효한 링크가 있다', async function () {
  await setup(this, { extra: 1, seed: ({ state, policy }) => {
    state.screens.target = policy('target');
    state.conversations[chatId('1')] = conversation(chatId('1'), 'target', '대화 상세', '이어서 볼 대화');
  } });
  this.draft = (await api(this.server)).state.screens.target.draft;
});
When('사용자가 그 링크를 연다', async function () {
  await canvas(this, '?screen=frame-1');
});
Then('해당 프로젝트의 지정 화면, 대화 또는 정책 검토를 바로 표시한다', async function () {
  await board(this.page).locator('[data-frame-id="frame-1"][data-workspace-selected]').waitFor();
  await this.page.goto(this.origin + '/conversations' + query({ conversation: chatId('1'), screen: 'target', panel: 'ai' }));
  await this.page.locator('#conversation-library-detail-title').filter({ hasText: '이어서 볼 대화' }).waitFor();
  await canvas(this, query({ screen: 'target', panel: 'policy', draft: this.draft.digest }));
  await this.page.locator('#gherkin-document[open]').getByRole('heading', { name: sample.title }).waitFor();
});

Given('현재 프로젝트에 저장된 메시지나 결과물이 있는 대화가 있다', async function () {
  await setup(this, { seed: ({ state }) => {
    state.screens.target = { history: conversation('', '', '', '이전 형식 대화').history };
    state.conversations[chatId('1')] = conversation(chatId('1'), 'target', '대화 상세', '먼저 저장한 대화');
    state.conversations[chatId('2')] = conversation(chatId('2'), 'project:policy', '프로젝트 정책', '나중에 저장한 대화', newer);
    state.conversations[chatId('3')] = { id: chatId('3'), frameId: 'target', frameTitle: '대화 상세', history: [], updatedAt: newer };
  } });
});
When('사용자가 이어하기를 연다', async function () { await work(this, '#continue'); });
Then('해당 대화를 최근 저장 순서로 한 번씩 표시하고 화면 또는 참고 파일과 마지막으로 저장된 결과를 표시한다', async function () {
  await listEntries(this.page, 'continue').first().waitFor();
  const entries = await listEntries(this.page, 'continue').allTextContents();
  assert.equal(entries.length, 3);
  assert.match(entries[0], /나중에 저장한 대화.*저장된 답변/);
  assert.match(entries.filter(text => text.includes('먼저 저장한 대화'))[0], /대화 상세.*저장된 답변/);
  assert.ok(entries.some(text => text.includes('이전 형식 대화')));
});
When('사용자가 대화를 선택한다', async function () {
  await section(this.page, 'continue').getByRole('link', { name: '나중에 저장한 대화' }).click();
});
Then('같은 대화와 저장된 작업 대상, 참고 자료와 결과물을 연다', async function () {
  assert.equal(new URL(this.page.url()).searchParams.get('conversation'), chatId('2'));
  await this.page.getByText('저장된 답변', { exact: true }).waitFor();
  await this.page.locator('#conversation-library-detail-frame').filter({ hasText: '화면을 연결하기 전' }).waitFor();
});

Given('대화의 작업 화면이 삭제됐고 이어갈 등록 화면이 없다', async function () {
  await setup(this, { extra: 2, seed: ({ state }) => {
    const screenReceipt = { id: 'frame-2', title: '제품 화면 2' };
    state.deletedScreens = {
      'frame-1': { title: '제품 화면 1', deletedAt: at },
      'historical-output': { title: '이전 출력', deletedAt: at, outputs: { [chatId('2')]: { screenReceipt } },
        legacyReceipts: { 'frame-1': screenReceipt } },
    };
    state.conversations[chatId('1')] = conversation(chatId('1'), 'frame-1', '제품 화면 1', '삭제 화면의 대화');
    state.conversations[chatId('2')] = conversation(chatId('2'), 'frame-1', '제품 화면 1', '후속 화면이 있는 대화');
    state.screens['frame-1'] = { history: conversation('', '', '', '후속 화면이 있는 이전 형식 대화').history };
  } });
});
When('사용자가 해당 대화의 기록을 연다', async function () {
  await work(this);
  await section(this.page, 'continue').getByRole('link', { name: '삭제 화면의 대화' }).click();
});
Then('삭제된 화면임을 표시하고 저장된 대화를 읽기 전용으로 연다', async function () {
  await this.page.getByText('삭제된 화면의 대화 · 읽기 전용', { exact: true }).waitFor();
  await section(this.page, 'conversation-detail').getByText('답변 저장된 답변', { exact: true }).waitFor();
  assert.equal(await this.page.getByRole('textbox').count(), 0);
  const successor = this.page.getByRole('link', { name: '후속 화면이 있는 대화', exact: true });
  assert.equal(new URL(await successor.getAttribute('href'), this.page.url()).searchParams.get('screen'), 'frame-2');
  const legacy = this.page.getByRole('link', { name: '후속 화면이 있는 이전 형식 대화', exact: true });
  assert.equal(new URL(await legacy.getAttribute('href'), this.page.url()).searchParams.get('screen'), 'frame-2');
  await successor.click();
  await this.page.locator('#conversation-library-detail-frame').filter({ hasText: '제품 화면 2' }).waitFor();
});

Given('현재 프로젝트에 결정 전인 유효한 정책 초안과 개발자가 열어 결정하지 않은 유효한 개발 요청이 있다', async function () {
  await setup(this, { extra: 3, seed: ({ state, policy, delivery }) => {
    state.screens.target = policy('target');
    for (const num of [1, 2, 3]) state.screens['frame-' + num] = policy('frame-' + num, true, '개발 요청 ' + num);
    state.developmentRequests['frame-1'] = delivery(requestId('1'), 'frame-1', state.screens['frame-1'], { openedAt: newer, codexRecipient: 'fixture-thread' });
    state.developmentRequests['frame-2'] = delivery(requestId('2'), 'frame-2', state.screens['frame-2'], { queuedAt: newer });
    state.developmentRequests['frame-3'] = delivery(requestId('3'), 'frame-3', state.screens['frame-3'], { openedAt: newer, decision: { value: 'approved', at: newer } });
    state.developmentRequestHistory[requestId('a')] = delivery(requestId('a'), 'frame-1', state.screens['frame-1'], { openedAt: at });
  } });
});
When('사용자가 검토 대기를 연다', async function () { await work(this, '#review'); });
Then('정책 검토 대기에는 화면과 초안 버전을 표시하고 선택하면 해당 버전의 원문 검토를 연다', async function () {
  const target = section(this.page, 'review').getByRole('link', { name: /대화 상세 · 초안/ });
  const draft = (await api(this.server)).state.screens.target.draft;
  assert.ok((await target.getAttribute('href')).includes('draft=' + draft.digest));
  await target.click();
  await this.page.locator('#gherkin-document[open]').getByRole('heading', { name: sample.title }).waitFor();
  await work(this, '#review');
});
Then('개발 승인 대기에는 정책 요청의 승인 버전 또는 화면 변경 요청의 전송 버전을 표시하고 선택하면 전송함의 해당 기록과 기존 승인 위치를 안내한다', async function () {
  const entry = listEntries(this.page, 'review').filter({ hasText: '개발 요청 1' });
  await entry.getByText(/승인 버전/).waitFor();
  await entry.getByRole('link').click();
  await section(this.page, 'request-detail').getByText('연결된 Codex 세션의 개발 승인 카드에서 결정합니다.', { exact: true }).waitFor();
  assert.equal(new URL(this.page.url()).searchParams.get('request'), requestId('1'));
});
Then('이전 버전과 결정이 끝난 항목은 검토 대기에서 제외하고 전송 전, 수신함 접수, 알림 전송 단계는 개발 요청 목록에 표시한다', async function () {
  const data = await requests(this);
  assert.deepEqual(data.review.development.map(item => item.id), [requestId('1')]);
  await listEntries(this.page, 'requests').filter({ hasText: '개발 요청 2' }).getByText('알림 전송', { exact: true }).waitFor();
  await listEntries(this.page, 'requests').filter({ hasText: '이전 버전' }).waitFor();
});

Given('현재 프로젝트의 작업 목록을 불러오지 못했다', async function () {
  await setup(this);
  await this.page.route('**/api/project-work', route => route.fulfill({ status: 503, json: { error: '시험용 오류' } }), { times: 1 });
});
Then('불러오지 못한 목록에 실패 상태와 다시 불러오기 동작을 표시한다', async function () {
  await section(this.page, 'continue').getByRole('alert').getByText(/시험용 오류/).waitFor();
  assert.equal(await this.page.getByText('이어갈 저장된 대화가 없습니다.').isVisible(), false);
});
When('다시 불러오기에 성공했고 표시할 항목이 없다', async function () {
  await section(this.page, 'continue').getByRole('button', { name: '다시 불러오기' }).click();
});
Then('해당 목록에 항목이 없음을 표시한다', async function () {
  await this.page.getByText('이어갈 저장된 대화가 없습니다.', { exact: true }).waitFor();
});

async function openDelivery(world) {
  await canvas(world, '?screen=target&panel=policy');
  await world.page.locator('#send-development-request').click();
  return world.page.locator('#development-request-dialog[open]');
}
Given('사용자가 화면 정책 또는 화면 변경의 작업 상세에서 개발 요청을 열었다', async function () {
  await setup(this, { extra: 1 });
  await api(this.server, '/api/draft', { input: sample });
  this.delivery = await openDelivery(this);
});
When('사용자가 전송 채널을 선택한다', async function () {
  await this.delivery.getByLabel('전달 방법').selectOption('github');
});
Then('전송 대상, 정책 또는 화면 변경 버전, 포함할 검수 범위와 해당 채널의 전송 요건을 표시한다', async function () {
  await this.delivery.getByText('전달용 수동 확인 미포함', { exact: true }).waitFor();
  await this.delivery.getByText('현재 정책 버전 승인', { exact: true }).waitFor();
  assert.equal(await this.delivery.locator('#development-request-screen').textContent(), '대화 상세');
  assert.match(await this.delivery.locator('#development-request-digest').textContent(), /^[a-f0-9]{64}$/);
});
Then('화면 정책 승인이 필요한 경로에서 현재 버전의 승인이 없으면 정책 검토로 연결한다', async function () {
  assert.equal(await this.delivery.getByRole('button', { name: '수신함에 보내기' }).isVisible(), false);
  await this.delivery.getByRole('link', { name: '정책 검토 열기' }).click();
  await this.page.locator('#gherkin-document[open]').getByRole('heading', { name: sample.title }).waitFor();
  await this.page.locator('#gherkin-document[open]').getByRole('button', { name: '이 버전 승인' }).click();
  await this.page.locator('#policy-approved-version').waitFor();
  const ready = await openDelivery(this);
  await ready.getByRole('button', { name: '수신함에 보내기' }).waitFor();
  const latest = (await api(this.server, '/api/draft', { input: { ...sample, title: '전송 전에 바뀐 초안' } })).screens.target.draft;
  await ready.getByRole('button', { name: '수신함에 보내기' }).click();
  await ready.getByRole('link', { name: '정책 검토 열기' })
    .and(this.page.locator('a[href*="draft=' + latest.digest + '"]')).click();
  await this.page.locator('#gherkin-document[open]').getByRole('heading', { name: latest.title }).waitFor();
  assert.equal((await requests(this)).requests.length, 0);

  const frameId = 'frame-1';
  const { version } = await api(this.server, '/api/screen-change-preview', { frameId, operation: '/api/delete-screen' });
  const { request } = await api(this.server, '/api/delete-screen', { frameId, reviewVersion: version });
  await work(this, query({ request: request.id }));
  const detail = section(this.page, 'request-detail');
  await detail.getByText('화면 삭제', { exact: true }).waitFor();
  await detail.getByRole('heading', { name: '변경 범위' }).waitFor();
  assert.equal((await requests(this)).requests[0].status, 'draft');
  await detail.getByRole('button', { name: '이 화면 변경 요청 보내기' }).click();
  await detail.getByText('수신함 접수', { exact: true }).waitFor();
});

Given('화면 정책 또는 화면 변경 요청을 에이전트 수신함으로 보낼 조건을 충족했다', async function () {
  await setup(this);
  this.approved = await approve(this.server);
  this.delivery = await openDelivery(this);
});
When('사용자가 전송을 확정하고 서버가 접수 ID를 반환한다', async function () {
  await this.delivery.getByRole('button', { name: '수신함에 보내기' }).click();
  const id = this.delivery.locator('#development-request-id');
  await id.waitFor();
  this.id = await id.textContent();
  assert.match(this.id, /^dev-[a-f0-9]{32}$/);
});
Then('접수 결과와 프로젝트 개발 요청 목록에서 같은 ID의 전송함 상세로 연결한다', async function () {
  await this.delivery.getByRole('link', { name: '요청 상세 보기' }).click();
  await section(this.page, 'request-detail').getByText(this.id, { exact: true }).waitFor();
  const link = section(this.page, 'requests').getByRole('link', { name: sample.title, exact: true });
  assert.equal(new URL(await link.getAttribute('href'), this.page.url()).searchParams.get('request'), this.id);
});
When('사용자가 해당 상세를 다시 연다', async function () { await this.page.reload(); });
Then('수신함 접수부터 결정까지 서버가 기록한 최신 상태, 전송 시각 및 마지막 처리 시각을 표시한다', async function () {
  const detail = section(this.page, 'request-detail');
  await detail.getByText('수신함 접수', { exact: true }).waitFor();
  await detail.getByText(this.approved.digest, { exact: true }).waitFor();
  for (const label of ['전송 시각', '마지막 처리']) {
    assert.notEqual(await detail.locator('dt').filter({ hasText: new RegExp('^' + label + '$') }).locator('xpath=following-sibling::dd[1]').textContent(), '-');
  }
});
Then('개발 승인만 기록된 요청의 구현 상태는 구현 결과 기록 없음으로 표시한다', async function () {
  await setupAdditionalApproved(this);
});
async function setupAdditionalApproved(world) {
  const page = world.page;
  await setup(world, { seed: ({ state, policy, delivery }) => {
    state.screens.target = policy('target', true);
    state.developmentRequests.target = delivery(requestId('b'), 'target', state.screens.target, {
      openedAt: at, decision: { value: 'approved', at: newer },
    });
  } });
  await page.close();
  await work(world, query({ request: requestId('b') }));
  await section(world.page, 'request-detail').getByText('구현 결과 기록 없음', { exact: true }).waitFor();
  const approvedPage = world.page;
  const completion = { commit: 'e'.repeat(40), files: ['product.mjs'], at: newer, actor: 'fixture' };
  await setup(world, { extra: 1, seed: ({ state, policy, delivery }) => {
    state.screens.target = policy('target', true);
    state.screens['frame-1'] = policy('frame-1', true);
    state.developmentRequests.target = delivery(requestId('b'), 'target', state.screens.target, {
      openedAt: at, decision: { value: 'approved', at: newer }, completion,
    });
    state.developmentRequests['frame-1'] = delivery(requestId('c'), 'frame-1', state.screens['frame-1'], {
      openedAt: at, codexRecipient: null,
    });
  } });
  await approvedPage.close();
  await work(world, query({ request: requestId('b') }));
  const detail = section(world.page, 'request-detail');
  await detail.getByText('개발 완료', { exact: true }).waitFor();
  await detail.getByText(completion.commit, { exact: true }).waitFor();
  assert.equal(await detail.getByText('구현 결과 기록 없음', { exact: true }).count(), 0);
  await work(world, query({ request: requestId('c') }));
  await detail.getByText('전송함의 직접 승인 링크에서 결정합니다.', { exact: true }).waitFor();

}

Given('개발 요청이 대체됐거나 승인 버전, 저장소, 화면 변경으로 서버가 해당 요청을 이전 버전으로 판정했다', async function () {
  await setup(this, { seed: ({ state, policy, delivery }) => {
    state.screens.target = policy('target', true, '현재 정책');
    const previous = policy('target', true, '이전 정책');
    state.developmentRequests.target = delivery(requestId('b'), 'target', state.screens.target);
    state.developmentRequestHistory[requestId('a')] = delivery(requestId('a'), 'target', previous, { decision: { value: 'approved', at } });
  } });
});
When('사용자가 목록 또는 이전 요청의 링크를 연다', async function () {
  await work(this, query({ request: requestId('a') }));
});
Then('해당 요청을 이전 버전으로 표시하고 원래 대상과 버전 및 기록된 결정을 보존한다', async function () {
  const detail = section(this.page, 'request-detail');
  await detail.getByText('이전 버전', { exact: true }).waitFor();
  await detail.getByText(/개발 승인 · /).waitFor();
  assert.notEqual(await detail.locator('dd').filter({ hasText: /^[a-f0-9]{64}$/ }).first().textContent(),
    (await api(this.server)).state.screens.target.draft.digest);
  assert.equal(await detail.getByRole('button', { name: '이 화면 변경 요청 보내기' }).count(), 0);
});
Then('현재 요청이 있으면 그 요청의 링크를 표시한다', async function () {
  const link = this.page.getByRole('link', { name: '현재 요청 보기' });
  assert.equal(new URL(await link.getAttribute('href'), this.page.url()).searchParams.get('request'), requestId('b'));
});

Given('GitHub 이슈가 확인되어 전달 기록이 저장됐거나 개발 요청 JSON 파일을 내려받았다', async function () {
  await setup(this, { seed: ({ state, policy }) => {
    state.screens.target = policy('target', true);
  } });
  const directory = join(this.project.directory, '.policy-canvas', 'state', 'onboarded-projects', this.project.id, 'handoff-requests');
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, 'a'.repeat(64) + '.receipt.json'), JSON.stringify({
    title: 'GitHub 확인 기록', repository: 'example/product', number: 42, url: 'https://github.com/example/product/issues/42',
    version: (await api(this.server)).state.screens.target.draft.digest, recordedAt: at,
  }));
  await writeFile(join(directory, 'b'.repeat(64) + '.receipt.json'), '{');
});
When('사용자가 해당 전달 결과를 확인한다', async function () {
  await work(this, '#requests');
});
Then('GitHub의 경우 프로젝트 개발 요청에서 기록된 저장소와 이슈 번호 및 링크를 연다', async function () {
  const issue = section(this.page, 'requests').getByRole('link', { name: 'example/product #42' });
  assert.equal(await issue.getAttribute('href'), 'https://github.com/example/product/issues/42');
  await section(this.page, 'requests').getByText('일부 GitHub 전달 기록을 읽을 수 없습니다.').waitFor();
  await section(this.page, 'continue').getByText('이어갈 저장된 대화가 없습니다.').waitFor();
});
Then('파일의 경우 내려받은 파일명과 외부 수신 상태를 확인할 수 없음을 표시한다', async function () {
  const modal = await openDelivery(this);
  await modal.getByLabel('전달 방법').selectOption('file');
  const response = this.page.waitForEvent('download');
  await modal.getByRole('button', { name: 'JSON 파일 내려받기' }).click();
  const filename = (await response).suggestedFilename();
  assert.match(filename, /^development-request-target-[a-f0-9]{8}\.json$/);
  await modal.getByRole('status').filter({ hasText: filename }).filter({ hasText: '외부 수신 상태는 확인할 수 없습니다.' }).waitFor();
});

Given('화면이 등록된 프로젝트의 캔버스를 열었다', async function () {
  await setup(this, { extra: 8 });
  await canvas(this);
});
When('사용자가 캔버스를 본다', async function () { await this.page.locator('#zoom').waitFor(); });
Then('화면 목록, 현재 배율, 확대·축소와 전체·선택 맞춤을 한 곳에 한 벌로 표시한다', async function () {
  const controls = this.page.getByRole('group', { name: '캔버스 보기' });
  for (const name of ['화면 목록', '확대', '축소', '화면 맞춤']) assert.equal(await controls.getByRole('button', { name, exact: true }).count(), 1);
  assert.equal(await board(this.page).locator('.canvas-tools').isVisible(), false);
  const standalone = await this.browser.newPage();
  await standalone.goto(this.origin + '/canvas-board');
  await standalone.locator('.canvas-tools').waitFor();
  await standalone.close();
  await controls.getByRole('button', { name: '화면 맞춤' }).click();
  await controls.getByRole('button', { name: /전체 맞춤/ }).waitFor();
  await controls.getByRole('button', { name: /선택 맞춤/ }).waitFor();
  await controls.getByRole('button', { name: /전체 맞춤/ }).click();
});
When('사용자가 캔버스를 이동하거나 확대·축소한다', async function () {
  this.before = await settledZoom(this.page);
  await this.page.getByRole('button', { name: '확대', exact: true }).click();
});
Then('현재 배율은 보기 도구에, 현재 보이는 영역은 미니맵에 갱신한다', async function () {
  await this.page.waitForFunction(value => document.querySelector('#zoom').textContent !== value, this.before);
  const zoom = await settledZoom(this.page);
  assert.ok(Number.parseFloat(zoom) > Number.parseFloat(this.before));
  await board(this.page).locator('.canvas-minimap-visible').waitFor();
});

Given('좁은 화면에서 캔버스를 사용하거나 키보드로 화면 목록을 열었다', async function () {
  await setup(this, { extra: 1 });
  await this.page.setViewportSize({ width: 390, height: 844 });
  await canvas(this);
});
async function settledZoom(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    let previousZoom;
    let stableFrames = 0;
    let frame;
    const timeout = setTimeout(() => {
      cancelAnimationFrame(frame);
      reject(new Error('The board and toolbar zoom did not settle to the same value.'));
    }, 8000);
    function sample() {
      const toolbarZoom = document.querySelector('#zoom')?.textContent;
      const boardZoom = document.querySelector('#board-frame')?.contentDocument?.querySelector('.canvas-tools output')?.textContent;
      const zoom = boardZoom && boardZoom === toolbarZoom ? boardZoom : null;
      // A fit can update the board and toolbar on different animation frames.
      stableFrames = zoom && zoom === previousZoom ? stableFrames + 1 : 0;
      previousZoom = zoom;
      if (stableFrames >= 4) {
        clearTimeout(timeout);
        resolve(zoom);
        return;
      }
      frame = requestAnimationFrame(sample);
    }
    frame = requestAnimationFrame(sample);
  }));
}

When('사용자가 화면을 선택해 검토를 열고 닫는다', async function () {
  const list = this.page.getByRole('button', { name: '화면 목록', exact: true });
  await list.focus();
  await this.page.keyboard.press('Enter');
  const choice = board(this.page).locator('.choice-list-button').filter({ hasText: '제품 화면 1' });
  await choice.waitFor();
  await choice.focus();
  await this.page.keyboard.press('Enter');
  await board(this.page).locator('[data-frame-id="frame-1"][data-workspace-selected]').waitFor();
  await this.page.waitForFunction(() => document.activeElement.id === 'screens-toggle');

  const fitted = await settledZoom(this.page);
  await this.page.getByRole('button', { name: '확대', exact: true }).click();
  await this.page.waitForFunction(value => document.querySelector('#zoom').textContent !== value, fitted);
  this.zoom = await settledZoom(this.page);
  assert.notEqual(this.zoom, fitted);
  this.boardHeight = await this.page.locator('#board-frame').evaluate(frame => frame.clientHeight);

  await this.page.getByRole('button', { name: '화면 검토', exact: true }).focus();
  await this.page.keyboard.press('Enter');
  await this.page.locator('#screen-title').filter({ hasText: '제품 화면 1' }).waitFor();
  await this.page.waitForFunction(height => document.querySelector('#board-frame').clientHeight < height, this.boardHeight);
  assert.equal(await settledZoom(this.page), this.zoom);
  await this.page.getByRole('button', { name: '화면 검토 닫기', exact: true }).focus();
  await this.page.keyboard.press('Enter');
});

Then('검토를 열 때의 선택 화면과 배율을 유지한 채 캔버스로 돌아가고 키보드 초점을 검토를 연 조작으로 돌려준다', async function () {
  await this.page.waitForFunction(() => document.activeElement.id === 'properties-toggle');
  await this.page.waitForFunction(height => document.querySelector('#board-frame').clientHeight === height, this.boardHeight);
  await board(this.page).locator('[data-frame-id="frame-1"][data-workspace-selected]').waitFor();
  assert.equal(await settledZoom(this.page), this.zoom);
});
