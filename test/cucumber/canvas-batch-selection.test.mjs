import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { api, confirmationPolicy, fixture, sample, unusedPort, waitForServer } from './canvas-fixture.mjs';

test('캔버스에서 묶어 선택한 화면의 정책과 개발 요청을 확인하고 작성한다', { timeout: 40_000 }, async t => {
  const project = await fixture('여러 화면 검토', undefined, undefined, 2, undefined, { policies: [confirmationPolicy] });
  t.after(() => project.close());
  const server = project.launch(await unusedPort());
  await waitForServer(server, server.origin);
  const policy = (await api(server)).policies.find(item => item.id === confirmationPolicy.id);
  assert.ok(policy);
  await api(server, '/api/link-policy', { frameId: 'frame-1', policyId: policy.id, digest: policy.digest });
  await api(server, '/api/draft', { frameId: 'frame-2', input: sample });
  const approvedTitle = '제품 화면 1 개발 정책';
  const { screens } = await api(server, '/api/draft', { frameId: 'frame-1', input: { ...sample, title: approvedTitle } });
  const { digest } = screens['frame-1'].draft;
  const { inspection } = await api(server, '/api/inspect-draft', { frameId: 'frame-1', digest });
  await api(server, '/api/approve', { frameId: 'frame-1', digest, inspection });

  const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 930 } });
  page.setDefaultTimeout(7000);
  const errors = [];
  const writes = [];
  const requestedModels = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (request.method() !== 'POST') return;
    const route = new URL(request.url()).pathname;
    writes.push(route);
    if (route.endsWith('/api/batch-policy')) {
      const { action, model } = request.postDataJSON();
      if (action === 'discuss' || action === 'generate') requestedModels.push(model);
    }
  });
  const requests = [
    { id: 'dev-' + '1'.repeat(32), title: '선택된 화면의 개발 요청', screen: { id: 'frame-1', title: '제품 화면 1' },
      status: 'draft', current: true, sentAt: '2026-12-14T08:00:00Z' },
    { id: 'dev-' + '2'.repeat(32), title: '선택 밖 개발 요청', screen: { id: 'target', title: '대화 상세' },
      status: 'sent', current: true, sentAt: '2026-12-14T08:00:00Z' },
  ];
  await page.route('**/api/development-outbox', route => route.fulfill({ json: { requests, codexEnabled: true } }));
  await page.goto(server.origin + server.project + '/?screen=target');
  const board = page.frameLocator('#board-frame');
  const cards = board.locator('.canvas-artboard');
  const card = id => cards.locator('xpath=self::*[@data-frame-id="' + id + '"]');
  const toggle = page.locator('#batch-select-toggle');
  await toggle.waitFor();
  const viewport = board.locator('#policy-canvas-viewport');
  const first = card('frame-1');
  const second = card('frame-2');
  await second.waitFor();
  await board.locator('iframe.inline-frame').waitFor();
  await page.locator('#frame-empty').waitFor({ state: 'hidden' });
  await page.locator('#fit-menu-toggle').click();
  await page.locator('#fit-all').click();
  await page.waitForFunction(() => {
    const frame = document.querySelector('#board-frame');
    const viewport = frame?.contentDocument?.querySelector('#policy-canvas-viewport')?.getBoundingClientRect();
    const cards = frame?.contentDocument?.querySelectorAll('.canvas-artboard');
    return viewport && cards?.length === 3 && Array.from(cards).every(card => {
      const bounds = card.getBoundingClientRect();
      return bounds.left >= viewport.left && bounds.right <= viewport.right;
    });
  });
  const [view, box1, box2] = await Promise.all([viewport.boundingBox(), first.boundingBox(), second.boundingBox()]);
  const right = Math.min(box2.x + box2.width - 4, view.x + view.width - 4);
  const startY = Math.min(Math.max(view.y + 4, box2.y - 5), box2.y + box2.height - 4);
  const endY = Math.min(view.y + view.height - 4, Math.max(box1.y + box1.height, box2.y + box2.height) + 8);
  const all = board.locator('[data-batch-selected].canvas-artboard');
  await page.mouse.move(right, startY);
  await page.mouse.down();
  await page.mouse.move(box1.x + 10, endY, { steps: 12 });
  await board.locator('.canvas-marquee').waitFor();
  await page.mouse.up();
  await page.locator('#canvas-batch-status').getByText('2개 화면 선택', { exact: true }).waitFor();
  assert.deepEqual(await all.evaluateAll(elements => elements.map(element => element.dataset.frameId)), ['frame-1', 'frame-2']);
  assert.equal(await card('target').getAttribute('data-workspace-selected'), '');
  const other = card('target').locator('.canvas-frame-title');
  await other.click({ modifiers: ['Shift'] });
  await page.locator('#canvas-batch-status').getByText('3개 화면 선택', { exact: true }).waitFor();
  await other.click({ modifiers: ['Shift'] });
  await page.locator('#canvas-batch-status').getByText('2개 화면 선택', { exact: true }).waitFor();

  await page.getByRole('button', { name: '정책 확인', exact: true }).click();
  const policies = page.locator('#batch-policy-dialog[open]');
  await policies.getByRole('heading', { name: '선택한 화면 2개의 정책', exact: true }).waitFor();
  await policies.getByRole('button', { name: policy.title, exact: true }).waitFor();
  await policies.getByText(sample.title, { exact: true }).waitFor();
  await policies.getByText('정책 초안 · 승인 대기', { exact: true }).waitFor();
  assert.equal(await policies.getByRole('heading', { name: '대화 상세', exact: true }).count(), 0);
  await policies.getByRole('button', { name: '닫기', exact: true }).click();
  assert.equal(await page.locator('#batch-review-policies').evaluate(button => button === document.activeElement), true);

  await page.getByRole('button', { name: '개발 요청 보기', exact: true }).click();
  const outbox = page.locator('#development-outbox[open]');
  await outbox.getByText('선택된 화면의 개발 요청', { exact: true }).waitFor();
  assert.equal(await outbox.getByText('선택 밖 개발 요청', { exact: true }).count(), 0);
  await outbox.getByText('요청이 없는 화면 · 제품 화면 2', { exact: false }).waitFor();
  await outbox.getByRole('button', { name: '닫기', exact: true }).click();
  await page.locator('#project-menu-toggle').click();
  await page.locator('#open-development-outbox').click();
  await outbox.getByText('선택 밖 개발 요청', { exact: true }).waitFor();
  assert.equal(await outbox.getByRole('button', { name: '새 개발 요청', exact: true }).isVisible(), false);
  await outbox.getByRole('button', { name: '닫기', exact: true }).click();
  assert.deepEqual(writes, []);

  await page.locator('#batch-review-requests').click();
  await outbox.getByRole('button', { name: '새 개발 요청', exact: true }).click();
  const batch = page.locator('#batch-work-dialog[open]');
  const stages = batch.getByRole('navigation', { name: '공통 정책 작성 단계' });
  await batch.getByRole('heading', { name: '개발 요청 검토' }).waitFor();
  await batch.getByText('선택한 화면의 공통 정책을 작성하고 승인하면 개발 요청을 보낼 수 있습니다.').waitFor();
  assert.deepEqual(await batch.locator('#batch-work-screens li').allTextContents(), ['제품 화면 1', '제품 화면 2']);
  assert.equal(await batch.getByRole('button', { name: '개발 요청 한 건 보내기', exact: true }).count(), 0);
  await batch.getByRole('button', { name: '공통 정책 작성', exact: true }).click();
  await batch.getByLabel('사용자 스토리와 공통 요구사항').fill('목표를 아직 모름');
  const discuss = batch.getByRole('button', { name: 'AI와 스토리 정리', exact: true });
  const model = batch.getByLabel('AI 모델', { exact: true });
  assert.equal(await model.inputValue(), '');
  assert.equal(await discuss.isDisabled(), true);
  assert.deepEqual(requestedModels, []);
  await assert.rejects(api(server, '/api/batch-policy', {
    frameIds: ['frame-1', 'frame-2'], action: 'discuss', requirement: '목표를 아직 모름', digest: null,
  }), /AI 모델을 선택해 주세요/);
  await model.selectOption('fixture-model');
  await discuss.click();
  await batch.getByText('회의 녹음을 마친 사용자가 마지막에 무엇을 확인해야 하나요?', { exact: true }).waitFor();
  assert.equal((await api(server)).state.batchPolicies, undefined);
  await batch.getByLabel('사용자 스토리와 공통 요구사항').fill('회의를 마친 사용자가 두 화면을 거쳐 재녹음 없이 처리 결과를 확인한다');
  await batch.getByRole('button', { name: 'AI와 스토리 정리', exact: true }).click();
  await batch.getByRole('heading', { name: '제안된 사용자 스토리' }).waitFor();
  await batch.getByRole('button', { name: '스토리 수정', exact: true }).click();
  assert.equal(await batch.locator('#batch-work-requirement').evaluate(el => el === document.activeElement), true);
  const discussion = (await api(server)).state.batchStories;
  assert.ok(Object.values(discussion)[0].proposal);
  assert.equal((await api(server)).state.batchPolicies, undefined);
  await batch.getByRole('button', { name: '닫기', exact: true }).click();
  await page.locator('#batch-write-policy').click();
  await batch.getByText('회의 녹음을 마친 사용자가 마지막에 무엇을 확인해야 하나요?', { exact: true }).waitFor();
  assert.equal(await model.inputValue(), 'fixture-model');
  await assert.rejects(api(server, '/api/batch-policy', {
    frameIds: ['frame-1', 'frame-2'], action: 'generate', storyDigest: Object.values(discussion)[0].proposal.digest, digest: null,
  }), /AI 모델을 선택해 주세요/);
  await batch.getByRole('button', { name: '이 스토리로 공통 정책 초안 만들기', exact: true }).click();
  await batch.getByText('공통 정책 초안이 저장됐습니다. 승인 대기 중입니다.').waitFor();
  assert.deepEqual(requestedModels, Array(3).fill('fixture-model'));
  assert.equal(await stages.getByRole('button', { name: '정책 검토' }).getAttribute('aria-current'), 'step');
  assert.equal(await batch.locator('#batch-work-policy-heading').evaluate(el => el === document.activeElement), true);
  await batch.locator('#batch-work-scenarios').getByRole('heading', { name: '공통으로 회의 상태 확인' }).waitFor();
  assert.equal(await batch.locator('#batch-work-tasks dt').count(), 2);
  await batch.getByText('제품 화면 1에서 저장 상태를 표시한다', { exact: true }).waitFor();
  await batch.getByText('제품 화면 2에서 저장 상태를 표시한다', { exact: true }).waitFor();
  await batch.locator('#batch-work-review').getByText('재녹음하지 않고 같은 회의 기록의 처리 결과를 확인한다', { exact: true }).waitFor();
  assert.deepEqual(await batch.locator('#batch-work-tasks dt').allTextContents(), ['제품 화면 2', '제품 화면 1']);
  assert.match(await batch.locator('#batch-work-source').textContent(), /사용자 가치 · 재녹음하지 않고[\s\S]*공통으로 회의 상태 확인[\s\S]*제품 화면 2의 상태 확인[\s\S]*제품 화면 1의 상태 확인/);

  let stored = (await api(server)).state;
  const [sharedPolicy] = Object.values(stored.batchPolicies);
  assert.deepEqual(sharedPolicy.scope.map(item => item.screen.id), ['frame-1', 'frame-2']);
  assert.equal(sharedPolicy.approvedAt, undefined);
  assert.equal(stored.screens['frame-1'].draft.title, approvedTitle);
  assert.equal(stored.screens['frame-2'].draft.title, sample.title);
  await stages.getByRole('button', { name: '개발 요청' }).click();
  assert.equal(await batch.getByRole('button', { name: '개발 요청 한 건 보내기', exact: true }).isVisible(), false);
  await batch.getByRole('button', { name: '닫기', exact: true }).click();
  await page.locator('#batch-write-policy').click();
  await batch.getByRole('button', { name: '이 공통 정책 승인', exact: true }).click();
  await batch.getByRole('button', { name: '묶음 개발 요청 검토', exact: true }).click();
  await batch.getByRole('button', { name: '개발 요청 한 건 보내기', exact: true }).click();
  await batch.getByRole('link', { name: '개발 요청 상세 보기', exact: true }).waitFor();
  const receipt = await batch.getByRole('link', { name: '개발 요청 상세 보기', exact: true }).getAttribute('href');
  const requestId = new URL(receipt, server.origin).searchParams.get('request');
  const delivered = await api(server, '/api/development-outbox');
  assert.equal(delivered.requests.length, 1);
  assert.equal(delivered.requests[0].id, requestId);
  assert.deepEqual(delivered.requests[0].screens.map(screen => screen.id), ['frame-1', 'frame-2']);
  const request = await api(server, '/api/development-request-preview', {
    frameIds: ['frame-1', 'frame-2'], digest: sharedPolicy.digest,
  });
  assert.equal(request.request.id, requestId);
  assert.deepEqual(request.brief.batch.story, sharedPolicy.story);
  assert.deepEqual(request.brief.batch.tasks.map(task => task.frameId), ['frame-2', 'frame-1']);
  assert.ok(request.brief.batch.tasks[0].contribution.includes('진행 상태를 확인한다'));
  assert.equal(request.brief.gherkin, sharedPolicy.source);
  const retried = await api(server, '/api/development-request-send', {
    frameIds: ['frame-2', 'frame-1'], digest: sharedPolicy.digest, version: request.version,
  });
  assert.equal(retried.request.id, requestId);

  await batch.getByRole('button', { name: '닫기', exact: true }).click();
  assert.equal(await all.count(), 2);
  await page.locator('#batch-write-policy').click();
  await stages.getByRole('button', { name: '스토리 협의' }).click();
  await batch.getByLabel('사용자 스토리와 공통 요구사항').fill('하나 누락 응답은 저장하지 않는다');
  await batch.getByRole('button', { name: 'AI와 스토리 정리', exact: true }).click();
  await batch.getByRole('button', { name: '이 스토리로 공통 정책 초안 만들기', exact: true }).click();
  await batch.getByText('AI가 전체 화면의 작업을 나누지 못했습니다.', { exact: false }).waitFor();
  stored = (await api(server)).state;
  assert.equal(Object.values(stored.batchPolicies)[0].digest, sharedPolicy.digest);
  await batch.getByRole('button', { name: '닫기', exact: true }).click();
  assert.equal(await all.count(), 2);

  await page.locator('#batch-clear').click();
  await page.locator('#canvas-batch').waitFor({ state: 'hidden' });
  assert.equal(await toggle.evaluate(button => button === document.activeElement), true);

  await toggle.click();
  await board.locator('[data-marquee-mode]').waitFor();
  const box = await first.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.locator('#canvas-batch-status').getByText('1개 화면 선택', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#canvas-batch').waitFor({ state: 'hidden' });
  assert.equal(await all.count(), 0);
  assert.equal(writes.filter(path => path.endsWith('/api/development-request-send')).length, 1);
  assert.deepEqual(errors, []);
});

test('첫 React 렌더 전에 도착한 보드 선택을 복원하고 중복 핸들러를 거부한다', { timeout: 20_000 }, async t => {
  const project = await fixture();
  t.after(() => project.close());
  const server = project.launch(await unusedPort());
  await waitForServer(server, server.origin);
  const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 680, height: 800 } });
  await page.route('**/batch-toolbar-probe', route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><html lang="ko"><main><div id="toggle"></div><div id="toolbar"></div><iframe></iframe></main></html>',
  }));
  await page.goto(server.origin + '/batch-toolbar-probe');
  const result = await page.evaluate(async () => {
    const { mountBatchSelection } = await import('/canvas-react/canvas.js');
    const { createBoardTransport } = await import('/canvas-board-transport.js');
    const board = document.querySelector('iframe');
    const transport = createBoardTransport({ board, location, projectUrl: path => path, readStoredScreen: () => null });
    const catalog = new Map();
    const noop = () => {};
    const toggleSlot = document.querySelector('#toggle');
    const mount = mountBatchSelection({
      toggleSlot,
      toolbarSlot: document.querySelector('#toolbar'),
      post: noop,
      catalog,
      actions: { reviewRequests: noop, createRequest: noop, writePolicy: noop, reviewPolicies: noop, focusBoard: noop },
    });

    let duplicateError;
    try {
      transport.listen(mount.boardMessages, mount.boardMessages);
    } catch (error) {
      duplicateError = error.message;
    }
    const dispose = transport.listen(mount.boardMessages);
    const dispatch = (source, ids, mode) => window.dispatchEvent(new MessageEvent('message', {
      source, origin: location.origin, data: { type: 'board:batch', ids, mode },
    }));
    dispatch(board.contentWindow, ['target', 'target'], true);
    const receivedBeforeRender = !toggleSlot.firstElementChild && mount.mode();
    catalog.set('target', { id: 'target', title: '대화 상세' });
    mount.refresh();

    dispatch(window, [], false);
    dispatch(board.contentWindow, null, false);
    dispose();
    dispatch(board.contentWindow, [], false);
    return { duplicateError, receivedBeforeRender };
  });

  assert.deepEqual(result, {
    duplicateError: 'Duplicate board message handler: board:batch',
    receivedBeforeRender: true,
  });
  const toggle = page.getByRole('button', { name: '여러 화면 선택', pressed: true });
  await toggle.waitFor();
  assert.equal(await toggle.isEnabled(), true);
  await page.getByRole('status').getByText('1개 화면 선택', { exact: true }).waitFor();
});
