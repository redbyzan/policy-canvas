import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { htmlAreaEditFrame } from '../../lib/frame.mjs';
import { api, confirmationPolicy, fixture, selectFixtureModel, unusedPort, waitForServer } from './canvas-fixture.mjs';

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

test('시안을 생성하는 동안 현재 탭과 선택 영역을 유지하고 종료 시 진행 표시를 지운다', { timeout: 35000 }, async t => {
  const project = await fixture(undefined, undefined, undefined, 1, `<!doctype html>
    <html><head><style>:root { --space-3: 12px; --space-4: 16px; }</style></head><body>
      <section id="review"><div aria-label="회의록 보기">
        <button type="button" aria-pressed="true">요약</button><button type="button" aria-pressed="false">대화 내용</button>
      </div><div id="transcript"><p>요약</p></div></section>
      <script>document.querySelector('#transcript').addEventListener('click', event => {
        if (event.target.matches('article button')) {
          event.target.closest('article').insertAdjacentHTML('beforeend', '<input aria-label="기존 별도 입력란">');
        }
      });
      for (const button of document.querySelectorAll('button[aria-pressed]')) button.onclick = () => {
        for (const tab of button.parentElement.children) tab.setAttribute('aria-pressed', String(tab === button));
        setTimeout(() => {
          document.querySelector('#transcript').innerHTML = button.textContent === '요약' ? '<p>요약</p>' :
            '<article><strong>화자 1</strong><p>금요일에 확인합니다.</p><button>이 기기 허용</button></article>';
        }, 100);
      };
      document.querySelector('#review').setAttribute('data-fixture-ready', '');</script>
    </body></html>`, { policies: [confirmationPolicy] });
  t.after(() => project.close());
  const server = project.launch(await unusedPort());
  await waitForServer(server, server.origin);
  const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1400, height: 920 }, reducedMotion: 'no-preference' });
  page.setDefaultTimeout(6000);
  page.on('pageerror', error => t.diagnostic(error.stack));
  let release;
  const paused = new Promise(resolve => { release = resolve; });
  let calls = 0;
  await page.route('**/api/dialogue', async route => {
    calls++;
    const body = route.request().postDataJSON();
    assert.equal(body.intent, 'design');
    assert.match(body.screenSelection.anchor.cssPath, /article:nth-of-type\(1\)$/);
    await paused;
    if (calls === 1) {
      await route.fulfill({ status: 503, json: { error: '다시 시도해 주세요.' } });
    } else {
      await route.continue();
    }
  });
  t.after(() => release());

  await page.goto(server.origin + server.project + '/?screen=target');
  const board = page.frameLocator('#board-frame');
  const frame = board.locator('iframe.inline-frame');
  const document = frame.contentFrame();
  await page.locator('#frame-empty').waitFor({ state: 'hidden' });
  // The fixture buttons appear before the inline script installs their handlers.
  await document.locator('#review[data-fixture-ready]').waitFor();
  const original = await frame.elementHandle();
  // Open the fixture tab without relying on the board's initial camera position.
  const transcriptTab = document.getByRole('button', { name: '대화 내용' });
  await transcriptTab.press('Enter');
  await transcriptTab.locator('xpath=self::*[@aria-pressed="true"]').waitFor();
  const row = document.locator('article');
  await row.locator('p').evaluate(node => node.click());
  assert.equal(await page.locator('#canvas-selection').isVisible(), false);
  await page.getByRole('button', { name: '바꿀 곳 고르기', exact: true }).click();
  await document.locator('#review[tabindex="0"]').waitFor();
  await row.evaluate(node => node.click());
  await page.locator('#canvas-selection-name').filter({ hasText: /^화자 1$/ }).waitFor();
  const request = '버튼 이름을 기기 승인으로 바꾸고 클릭하면 입력 시작';
  const areaMessage = page.locator('#canvas-message');
  const canvasProgress = page.locator('#canvas-area-progress');
  await areaMessage.fill(request);
  await selectFixtureModel(page, '#canvas-selection-model');
  await page.locator('#canvas-selection-send').click();

  await canvasProgress.filter({ hasText: 'AI가 시안을 만드는 중…' }).waitFor();
  await row.locator('xpath=self::*[@data-policy-canvas-working]').waitFor();
  const effect = document.locator('[data-policy-canvas-progress]');
  await effect.waitFor();
  assert.equal(await effect.evaluate(node => getComputedStyle(node, '::before').animationName), 'pc-area-sweep');
  assert.deepEqual(await effect.evaluate(node => {
    const box = node.getBoundingClientRect();
    return [box.left, box.top, box.width, box.height];
  }), await row.evaluate(node => {
    const box = node.getBoundingClientRect();
    return [box.left, box.top, box.width, box.height];
  }));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await effect.evaluate(node => new Promise((resolve, reject) => {
    const limit = performance.now() + 2000;
    function check() {
      if (getComputedStyle(node, '::before').animationName === 'none') resolve();
      else if (performance.now() < limit) requestAnimationFrame(check);
      else reject(new Error('The progress effect did not honor reduced motion.'));
    }
    check();
  }));
  assert.equal(await original.evaluate(node => node.isConnected), true);
  assert.equal(await page.locator('#canvas-selection').isVisible(), false);
  assert.equal(await row.getByRole('button', { name: '이 기기 허용' }).isVisible(), true);
  release();

  await canvasProgress.waitFor({ state: 'hidden' });
  await effect.waitFor({ state: 'hidden' });
  await page.getByText('다시 시도해 주세요.', { exact: true }).waitFor();
  assert.equal(await row.getAttribute('data-policy-canvas-working'), null);
  assert.equal(await page.locator('#message').inputValue(), request);
  await page.locator('#talk-send').click();
  await row.getByRole('button', { name: '기기 승인' }).waitFor();
  await page.getByRole('button', { name: '시안 확정' }).waitFor();
  assert.equal(await canvasProgress.isVisible(), false);
  assert.equal(await original.evaluate(node => node.isConnected), true);
  await page.getByText('시안을 화면에 표시했습니다.', { exact: true }).waitFor();
  await page.locator('#message').fill('Enter로 입력을 저장');
  await page.locator('#talk-send').click();
  await page.getByText('이전 요청의 시안을 표시하고 있습니다.', { exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: '동작 정책 열기', exact: true }).count(), 0);
  await page.getByRole('button', { name: '원본 보기' }).click();
  await row.getByRole('button', { name: '이 기기 허용' }).waitFor();
  const followUp = '버튼 좌우 여백도 확인해 주세요.';
  await page.locator('#message').fill(followUp);
  await page.getByRole('button', { name: 'HTML에서 시안 보기', exact: true }).click();
  await frame.locator('xpath=self::*[not(@data-area-editing)]').waitFor();
  await row.getByRole('button', { name: '기기 승인' }).waitFor();
  await board.getByText('시안 미리보기 · 적용 전', { exact: true }).waitFor();
  assert.equal(await row.getAttribute('data-policy-canvas-draft-area'), '');
  const pausedEdit = (await api(server)).state.screens.target.screenEdit;
  assert.ok(pausedEdit.preview);
  assert.equal(pausedEdit.applied, undefined);
  assert.equal(pausedEdit.resume.mode, 'ai');
  assert.match(pausedEdit.resume.selection.anchor.cssPath, /article:nth-of-type\(1\)$/);
  assert.match(pausedEdit.resume.selection.anchor.textQuote, /이 기기 허용/);
  assert.equal(pausedEdit.resume.view[0].label, '대화 내용');

  const savedResponse = pausedEdit.history.findLast(message => message.role === 'assistant').text;
  assert.ok(savedResponse);

  async function checkDraftConversation(tab) {
    await tab.locator('#transcript').getByText(request, { exact: true }).waitFor();
    await tab.locator('#transcript [data-role=assistant]').last().getByText(savedResponse, { exact: true }).waitFor();
    await tab.locator('#area-edit-ai[aria-pressed="true"]').waitFor();
    assert.equal(await tab.locator('#ai-area-name').textContent(), '화자 1');
  }

  await board.getByRole('button', { name: '시안 대화 이어가기', exact: true }).click();
  await checkDraftConversation(page);
  assert.equal(await original.evaluate(node => node.isConnected), true);
  assert.equal(await page.locator('#message').inputValue(), followUp);
  await page.getByRole('button', { name: 'HTML에서 시안 보기', exact: true }).click();
  await row.getByRole('button', { name: '기기 승인' }).waitFor();

  await page.locator('#ai-toggle').click();
  await page.locator('#open-draft-conversation').waitFor();
  await page.locator('#conversation-list-toggle').click();
  await page.locator('#conversation-list-items').getByRole('button', { name: /시안 대화.*화자 1/ }).click();
  await checkDraftConversation(page);
  await page.getByRole('button', { name: 'HTML에서 시안 보기', exact: true }).click();

  const library = await browser.newPage({ viewport: { width: 1400, height: 920 } });
  await library.route('**/api/workspace**', async route => {
    const response = await route.fetch();
    const payload = await response.json();
    // Older saves could capture the selected area's text while the draft was visible.
    const anchor = payload.state.screens.target.screenEdit.resume.selection.anchor;
    anchor.textQuote = anchor.textQuote.replace('이 기기 허용', '기기 승인');
    await route.fulfill({ response, json: payload });
  });
  await library.goto(server.origin + server.project + '/conversations');
  await library.locator('#conversation-library-items').getByRole('link', { name: /시안 대화.*화자 1/ }).click();
  await library.waitForURL(url => url.searchParams.get('conversation')?.startsWith('screen-edit:') && !url.pathname.endsWith('/conversations'));
  await checkDraftConversation(library);
  await library.getByRole('button', { name: 'HTML에서 시안 보기', exact: true }).click();
  assert.equal(new URL(library.url()).searchParams.get('conversation'), null);
  await library.close();

  await document.getByRole('button', { name: '대화 내용' }).evaluate(node => node.click());
  await row.getByRole('button', { name: '기기 승인' }).waitFor();
  await page.getByRole('button', { name: '수정 이어가기', exact: true }).click();
  await frame.locator('xpath=self::*[@data-area-editing]').waitFor();
  assert.equal(await original.evaluate(node => node.isConnected), true);
  assert.equal(await page.locator('#message').inputValue(), followUp);

  await page.locator('#edit-screen').click();
  await page.getByRole('button', { name: '수정 이어가기', exact: true }).waitFor();
  async function goToScreen(title) {
    await page.locator('#screens-toggle').click();
    await board.locator('#canvas-screens').getByRole('button', { name: new RegExp(title) }).click();
  }
  await goToScreen('제품 화면 1');
  await goToScreen('대화 상세');
  await row.getByRole('button', { name: '기기 승인' }).waitFor();

  const reopened = await browser.newPage({ viewport: { width: 1400, height: 920 } });
  reopened.setDefaultTimeout(5000);
  await reopened.goto(server.origin + server.project + '/?screen=target');
  const reopenedDocument = reopened.frameLocator('#board-frame').frameLocator('iframe.inline-frame');
  const reopenedRow = reopenedDocument.locator('article');
  await reopenedRow.getByRole('button', { name: '기기 승인' }).waitFor();
  assert.equal(await reopenedRow.getAttribute('data-policy-canvas-draft-area'), '');
  await reopened.getByRole('button', { name: '수정 이어가기', exact: true }).click();
  await reopened.getByRole('button', { name: '이전 시안 확정' }).waitFor();
  await selectFixtureModel(reopened);
  await reopened.locator('#message').fill('버튼을 누르면 화자 이름 위치에 입력창 표시');
  await reopened.locator('#talk-send').click();
  await reopened.locator('#transcript').getByText('기존 화자 이름 자리에 입력란이 열립니다.', { exact: true }).waitFor();
  await reopened.getByRole('button', { name: 'HTML에서 시안 보기', exact: true }).click();
  const trigger = reopenedRow.getByRole('button', { name: '기기 승인' });
  await trigger.click();
  const name = reopenedRow.getByRole('textbox', { name: '화자 이름' });
  await name.waitFor();
  assert.equal(await reopenedRow.getByRole('textbox', { name: '기존 별도 입력란' }).count(), 0);
  assert.equal(await name.inputValue(), '화자 1');
  assert.equal(await reopenedRow.locator('strong').isVisible(), false);
  await name.fill('화자 A');
  await name.press('Escape');
  assert.equal(await reopenedRow.locator('strong').textContent(), '화자 1');
  await trigger.click();
  await name.fill('화자 B');
  await name.press('Enter');
  assert.equal(await reopenedRow.locator('strong').textContent(), '화자 B');
  await trigger.click();
  await name.fill('화자 C');
  await name.blur();
  assert.equal(await reopenedRow.locator('strong').textContent(), '화자 C');
  assert.equal((await api(server)).state.screens.target.links, undefined);
  await reopened.close();

  await page.reload();
  await row.getByRole('button', { name: '기기 승인' }).waitFor();
  await page.getByRole('button', { name: '원본 비교 및 적용', exact: true }).click();
  const returnedFrame = await frame.elementHandle();
  await page.getByRole('button', { name: '시안 확정', exact: true }).click();
  const confirmation = page.locator('#confirm-screen-change');
  await confirmation.waitFor();
  assert.equal(await confirmation.isDisabled(), true);
  assert.equal(await page.locator('#apply-and-open-development').isDisabled(), true);
  await page.locator('#screen-change-policy').selectOption(confirmationPolicy.id);
  await confirmation.click();
  await page.getByText('시안 적용됨', { exact: true }).waitFor();
  const applied = (await api(server)).state.screens.target;
  assert.equal(applied.links[0].id, confirmationPolicy.id);
  assert.equal(applied.screenEdit.applied.interaction.kind, 'inline-edit');
  await page.locator('#edit-screen').click();
  await frame.locator('xpath=self::*[not(@data-area-editing)]').waitFor();
  assert.equal(await returnedFrame.evaluate(node => node.isConnected), true);
  assert.equal(await row.getByRole('button', { name: '기기 승인' }).isVisible(), true);
  await page.reload();
  await document.getByRole('button', { name: '대화 내용' }).evaluate(node => node.click());
  await row.getByRole('button', { name: '기기 승인' }).waitFor();
  await page.getByRole('button', { name: '바꿀 곳 고르기', exact: true }).click();
  await document.locator('#review[tabindex="0"]').waitFor();
  await row.evaluate(node => node.click());
  await areaMessage.fill('이미 적용된 배치 지정');
  await page.locator('#canvas-selection-send').click();
  await page.getByText('화면에서 표시할 수 있는 변경을 확인하지 못했습니다.', { exact: true }).waitFor();
  assert.equal(await page.locator('#screen-edit-apply').isVisible(), false);
  assert.equal(await row.getByRole('button', { name: '기기 승인' }).isVisible(), true);
});

test('선택 영역 질문과 반복 섹션의 범위 선택을 실제 시안 대화에서 처리한다', { timeout: 30000 }, async t => {
  const file = (id, name) => `<section id="${id}" class="review-file"><header><h2>${name}</h2></header>
    <div class="review-fields"><div class="field"><label>워크시트<select><option>${name}</option></select></label></div>
    <div class="field"><label>연결 열<select><option>연락처</option></select></label></div></div></section>`;
  const project = await fixture(undefined, undefined, undefined, 1, `<!doctype html>
    <html><head><style>:root { --space-3: 12px; --space-4: 16px; } select { width: 120px; }</style></head><body><main id="files">
    ${file('orders', '합성 주문')}${file('support', '합성 상담')}</main></body></html>`);
  t.after(() => project.close());
  const server = project.launch(await unusedPort());
  await waitForServer(server, server.origin);
  const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1400, height: 920 } });
  page.setDefaultTimeout(6000);
  page.on('pageerror', error => t.diagnostic(error.stack));
  await page.goto(server.origin + server.project + '/?screen=target');
  const board = page.frameLocator('#board-frame');
  await board.locator('iframe.inline-frame').waitFor();
  await page.getByRole('button', { name: '바꿀 곳 고르기', exact: true }).click();
  const inspect = board.locator('iframe.inline-frame[data-area-inspect]');
  await inspect.waitFor();
  const frame = board.frameLocator('iframe.inline-frame');
  await inspect.contentFrame().locator('#orders select').first().click();
  await page.locator('#canvas-selection-edit').click();
  await board.locator('iframe.inline-frame[data-area-editing]').waitFor();
  await page.getByRole('button', { name: 'AI로 수정', exact: true }).click();
  await selectFixtureModel(page);
  const submit = async text => {
    await page.locator('#message').fill(text);
    await page.locator('#talk-send').click();
  };
  const values = async () => frame.locator('.field:first-child select').evaluateAll(nodes =>
    nodes.map(node => [node.value, getComputedStyle(node).width]));
  async function waitForWidths(widths) {
    await frame.locator('main').evaluate((node, expected) => new Promise((resolve, reject) => {
      const deadline = performance.now() + 2500;
      function measure() {
        const controls = Array.from(node.querySelectorAll('.field:first-child select'));
        if (controls.length === expected.length && controls.every((control, index) => getComputedStyle(control).width === expected[index])) resolve();
        else if (performance.now() >= deadline) reject(new Error('선택한 범위에 기대한 너비가 반영되지 않았습니다.'));
        else requestAnimationFrame(measure);
      }
      measure();
    }), widths);
  }
  const initial = [['합성 주문', '120px'], ['합성 상담', '120px']];
  const updated = [['합성 주문', '190px'], ['합성 상담', '190px']];
  const question = '시트가 여러개, 열이 여러개 일경우에 화면구성은 어떻게 되나요?';
  await submit(question);
  await page.getByText('워크시트와 연결 열을 파일별로 선택합니다.', { exact: true }).waitFor();
  assert.deepEqual(await values(), initial);
  await submit('선택기 너비를 150px로 바꿔 주세요');
  await page.getByRole('button', { name: '선택한 곳만' }).click();
  await waitForWidths(['150px','120px']);
  const single = [['합성 주문', '150px'], ['합성 상담', '120px']];
  await submit('선택기 너비를 190px로 바꿔 주세요');
  const both = page.getByRole('button', { name: '같은 섹션 모두 (2곳)' });
  await both.waitFor();
  assert.deepEqual(await values(), single);
  await both.click();
  await page.getByRole('button', { name: '시안 확정' }).waitFor();
  await waitForWidths(['190px','190px']);
  assert.deepEqual(await values(), updated);
  await page.getByRole('button', { name: '원본 보기', exact: true }).click();
  await waitForWidths(['120px','120px']);
  assert.deepEqual(await values(), initial);
  await submit(question);
  const replies = page.getByText('워크시트와 연결 열을 파일별로 선택합니다.', { exact: true });
  await replies.nth(1).waitFor();
  assert.deepEqual(await values(), initial);
  await page.getByRole('button', { name: '시안 보기', exact: true }).click();
  await waitForWidths(['190px','190px']);
  assert.deepEqual(await values(), updated);
  await page.locator('#area-edit-undo').click();
  await waitForWidths(['150px','120px']);
  assert.deepEqual(await values(), single);
  await page.locator('#area-edit-redo').click();
  await waitForWidths(['190px','190px']);
  assert.deepEqual(await values(), updated);
  await frame.locator('#support').evaluate(node => node.remove());
  await waitForWidths(['150px']);
});
