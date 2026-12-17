import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { After, Given, When, Then, setDefaultTimeout } from '@cucumber/cucumber';
import { chromium } from 'playwright';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { api, approve, fixture, selectFixtureModel, unusedPort, waitForServer } from './canvas-fixture.mjs';

setDefaultTimeout(30_000);

After(async function () {
  await this.browser?.close();
  await Promise.all((this.fixtures ?? []).map(project => project.close()));
});

async function project(world, name, id, port, extraFrames) {
  const directory = await fixture(name, id, port, extraFrames);
  (world.fixtures ??= []).push(directory);
  return directory;
}

async function launch(world, extraFrames) {
  const directory = await project(world, undefined, undefined, undefined, extraFrames);
  world.server = directory.launch(await unusedPort());
  await waitForServer(world.server, world.server.origin);
}

async function open(world, query) {
  world.browser ??= await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  const page = await world.browser.newPage({ viewport: { width: 1440, height: 920 } });
  page.setDefaultTimeout(8_000);
  await page.goto(world.server.origin + world.server.project + '/?' + query);
  await page.locator('#frame-empty').waitFor({ state: 'hidden' });
  world.page = page;
  return page;
}

Given('승인된 정책이 있다', async function () {
  await launch(this);
  this.approved = await approve(this.server);
});

Given(/^프로젝트 캔버스를 열었고 HTML, 이미지, PDF, Markdown, PowerPoint\(PPT\/PPTX\), Excel\(XLS\/XLSX\), Word\(DOC\/DOCX\) 중 한 형식의 파일을 준비했다$/, async function () {
  const directory = await project(this);
  await rm(join(directory.directory, '.policy-canvas', 'state', 'project-sources.json'));
  this.fileProject = directory;
  this.server = directory.launch(await unusedPort());
  await waitForServer(this.server, this.server.origin);
  await open(this, 'screen=target');
  this.file = { name: '재고.md', source: '# 재고 주문\n\n정책 파일 근거: 재고 주문\n\n한 주문당 최대 37개까지 제출할 수 있다. 수량이 정상 범위여도 품목이 점검 중이면 주문을 보류한다.' };
});

When('사용자가 파일을 캔버스에 끌어 놓는다', async function () {
  const board = this.page.frameLocator('#board-frame');
  this.position = await board.locator('#policy-canvas-viewport').evaluate((viewport, file) => {
    const point = viewport.getBoundingClientRect();
    const x = point.left + point.width * .27;
    const y = point.top + point.height * .24;
    const bounds = viewport.querySelector('#canvas-world').getBoundingClientRect();
    const scale = parseFloat(viewport.style.getPropertyValue('--camera-zoom')) || 1;
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([file.source], file.name, { type: 'text/markdown' }));
    viewport.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer }));
    return { x: Math.round((Math.round(x) - bounds.left) / scale), y: Math.round((Math.round(y) - bounds.top) / scale) };
  }, this.file);
  await board.locator('.canvas-file').waitFor();
});

Then('파일을 현재 프로젝트에 저장하고 놓은 위치에 실제 내용 미리보기를 표시한다. 파일에서 새 화면 만들기 또는 새 정책 만들기를 선택하면 이 파일을 참고 자료로 연결한 화면 시안 또는 Gherkin 초안 작성 화면을 연다', async function () {
  const { state } = await api(this.server);
  const [file] = Object.values(state.canvasFiles);
  assert.equal(file.name, this.file.name);
  assert.ok(Math.abs(file.x - this.position.x) <= 1 && Math.abs(file.y - this.position.y) <= 1);
  const card = this.page.frameLocator('#board-frame').locator('.canvas-file');
  await card.frameLocator('iframe').getByRole('heading', { name: '재고 주문' }).waitFor();
  const projectUrl = this.server.origin + this.server.project;
  const canvas = projectUrl + '/?screen=target';
  const preview = await fetch(projectUrl + '/canvas-files/' + file.id);
  assert.match(preview.headers.get('content-security-policy'), /^sandbox;/);
  const savedConversations = new Map();
  for (const { purpose, openButton, draftButton } of [
    { purpose: 'screen', openButton: '새 화면 만들기', draftButton: 'AI로 화면 시안 만들기' },
    { purpose: 'policy', openButton: '새 정책 만들기', draftButton: 'AI로 정책 초안 만들기' },
  ]) {
    await this.page.goto(canvas);
    await this.page.locator('#canvas-file-upload:not(:disabled)').waitFor();
    const board = this.page.frameLocator('#board-frame');
    const openDraft = board.getByRole('button', { name: openButton });
    if (purpose === 'screen') {
      // A pending canvas fit can move the card under a held pointer.
      await board.frameLocator('iframe.inline-frame').getByRole('heading', { name: '대화 상세' }).waitFor();
      await openDraft.click({ trial: true });
      await openDraft.evaluate(button => {
        button.addEventListener('pointerdown', () => { button.dataset.testPointerDown = 'true'; }, { once: true });
      });
      const before = await openDraft.boundingBox();
      assert.ok(before);
      await this.page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
      await this.page.mouse.down();
      try {
        assert.equal(await openDraft.getAttribute('data-test-pointer-down'), 'true');
        await board.locator('#policy-canvas-viewport').evaluate(viewport => {
          viewport.dispatchEvent(new WheelEvent('wheel', { deltaX: 640, cancelable: true }));
        });
        const moved = await openDraft.boundingBox();
        assert.ok(moved && Math.abs(moved.x - before.x) > before.width, '카메라 이동으로 버튼이 포인터 아래에서 벗어났다');
      } finally {
        await this.page.mouse.up();
      }
    } else {
      await openDraft.press('Enter');
    }
    await this.page.getByText('참고 파일 · 재고.md', { exact: true }).waitFor();
    if (purpose === 'screen') await selectFixtureModel(this.page);
    const draft = this.page.getByRole('button', { name: draftButton });
    await this.page.locator('#message').fill('대화 입력');
    await this.page.locator('#conversation-workflow[data-compact]').waitFor();
    await this.page.locator('#message').clear();
    await this.page.getByRole('button', { name: '펼치기' }).click();
    await draft.click();
    const conversationId = new URL(this.page.url()).searchParams.get('conversation');
    if (purpose === 'screen') {
      const screen = this.page.frameLocator('#authored-screen-preview');
      await screen.getByRole('heading', { name: '재고 주문' }).waitFor();
      await screen.getByText('품목과 수량을 보여 줍니다. 파일의 기준으로 주문을 검토합니다.', { exact: true }).waitFor();
    } else {
      await this.page.getByRole('button', { name: '정책 내용 보기' }).click();
      await this.page.getByRole('dialog').getByText('수량이 비어 있다', { exact: true }).waitFor();
      await this.page.getByRole('dialog').getByText('37개 이하의 수량으로 제출한다', { exact: true }).waitFor();
      await this.page.getByRole('dialog').getByText('수량이 정상 범위여도 주문을 보류한다', { exact: true }).waitFor();
    }
    const conversation = (await api(this.server)).state.conversations[conversationId];
    savedConversations.set(conversationId, conversation);
    assert.equal(conversation.canvasFileId, file.id);
    assert.equal(conversation.canvasFilePurpose, purpose);
    if (purpose === 'policy') assert.equal(conversation.history.filter(message => message.role === 'user').length, 1);
  }
  const port = Number(new URL(this.server.origin).port);
  this.server.child.kill('SIGTERM');
  await this.server.exited;
  this.server = this.fileProject.launch(port);
  await waitForServer(this.server, this.server.origin);
  const reopened = (await api(this.server)).state;
  assert.deepEqual(reopened.canvasFiles[file.id], file);
  for (const [id, conversation] of savedConversations) assert.deepEqual(reopened.conversations[id], conversation);
  await this.page.goto(canvas);
  await card.frameLocator('iframe').getByRole('heading', { name: '재고 주문' }).waitFor();
});

When('사용자가 해당 정책의 승인 상세 화면을 연다', async function () {
  await open(this, 'screen=target&panel=policy');
});

Then('승인 정보 섹션에 해당 정책의 승인 버전과 승인 시각이 표시된다', async function () {
  const section = this.page.getByRole('term').filter({ hasText: '승인 버전' });
  await section.waitFor();
  assert.equal(await this.page.locator('#policy-approved-version').textContent(), this.approved.digest);
  const time = this.page.locator('#policy-approved-at');
  assert.equal(await time.getAttribute('datetime'), this.approved.at);
  assert.ok((await time.textContent()).trim());
});

Given('프로토타입의 시각 기록 없음 상태가 기존 승인 정책의 적용 범위에 있고 별도 화면으로 등록돼 있지 않다', async function () {
  await launch(this);
  this.approved = await approve(this.server);
  const workspace = await api(this.server, '/api/workspace?view=conversations');
  assert.ok(!workspace.conversationFrames.some(frame => frame.title === '시각 기록 없음'));
});

When('사용자가 그 상태의 시안을 확인하고 캔버스에 등록한다', async function () {
  const reply = await api(this.server, '/api/dialogue', { intent: 'chat', model: 'fixture-model', text: '시각 기록 없음 상태를 화면으로 만들어 주세요.' });
  const proposal = reply.screens.target.screenProposal;
  assert.ok(proposal);
  const preview = await fetch(this.server.origin + this.server.project + '/frame?screen=target&proposal=' + proposal.id);
  assert.equal(preview.status, 200);
  assert.match(await preview.text(), /기록 없음/);
  const body = { proposalId: proposal.id };
  const { version } = await api(this.server, '/api/screen-change-preview', { operation: '/api/register-screen', ...body });
  const { receipt } = await api(this.server, '/api/register-screen', { ...body, reviewVersion: version });
  this.added = receipt.id;
});

Then('새 화면에 상태와 출처를 표시하고 해당 정책의 원문 버전을 참고로 연결하며 기존 화면의 승인 상태를 유지한다', async function () {
  const { state } = await api(this.server);
  const reference = state.screens[this.added].sourcePolicy;
  assert.equal(reference.frameId, 'target');
  assert.equal(reference.digest, this.approved.digest);
  assert.equal(reference.source, state.screens.target.draft.source);
  assert.deepEqual(state.screens.target.approved, this.approved);
  const page = await open(this, 'screen=' + this.added + '&panel=policy');
  await page.getByRole('heading', { name: '참고한 승인 정책' }).waitFor();
  assert.match(await page.locator('#origin-policy-version').textContent(), new RegExp(reference.digest.slice(0, 12)));
  await page.getByRole('button', { name: '참고한 원문 보기' }).click();
  await page.getByRole('dialog').getByText('시각 기록이 없다', { exact: true }).waitFor();
});

Given('다른 프로젝트의 캔버스가 요청한 포트를 사용 중이다', async function () {
  this.occupied = await unusedPort();
  const first = await project(this, '첫 프로젝트', 'cucumber-first', this.occupied);
  this.first = first.launch();
  await waitForServer(this.first, this.first.origin);
  this.second = await project(this, '별도 프로젝트', 'cucumber-second', this.occupied);
});

When('사용자가 별도 실행을 선택하고 사용 가능한 포트에서 시작한다', async function () {
  const collision = this.second.launch();
  assert.deepEqual(await collision.exited, [1, null]);
  assert.match(collision.output(), /사용 중.*dev --port/);
  this.server = this.second.launch(await unusedPort());
  await waitForServer(this.server, this.server.origin);
});

Then('기존 캔버스가 계속 응답하고 새 인스턴스의 프로젝트 주소, 검토 링크와 AI 연결에 실제 실행 포트를 사용한다', async function () {
  assert.equal((await api(this.first)).activeProject, 'cucumber-first');
  assert.equal((await api(this.server)).activeProject, 'cucumber-second');
  const mcp = new Client({ name: 'canvas-port-test', version: '1.0.0' });
  try {
    await mcp.connect(new StdioClientTransport({ command: process.execPath,
      args: [fileURLToPath(new URL('../../scripts/policy-canvas.mjs', import.meta.url)), 'mcp', '--url', this.server.origin],
      cwd: this.second.directory }));
    const review = await mcp.callTool({ name: 'policy_canvas_review', arguments: { projectId: 'cucumber-second', screenId: 'target' } });
    assert.equal(review.isError ?? false, false, JSON.stringify(review.content));
    const link = review.structuredContent?.reviewUrl ?? review.content.map(part => part.text).join(' ').match(/http:\/\/127\.0\.0\.1:[^\s]+/)?.[0];
    assert.equal(new URL(link).origin, this.server.origin);
    assert.match(new URL(link).pathname, /\/p\/cucumber-second\//);
  } finally {
    await mcp.close();
  }
});

Given('포인터가 캔버스 안에 있고 배율이 확대·축소 한계 사이에 있다', async function () {
  await launch(this);
  await open(this, 'screen=target');
});

function measure(world) {
  return world.evaluate(element => {
    const { left, top } = element.getBoundingClientRect();
    return { left, top, scale: new DOMMatrixReadOnly(getComputedStyle(element).transform).a };
  });
}

function waitForCamera(world) {
  return world.evaluate(() => new Promise(resolve => {
    let frames = 5;
    const settle = () => --frames ? requestAnimationFrame(settle) : resolve();
    requestAnimationFrame(settle);
  }));
}

function minimapSnapshot(board) {
  return board.getByRole('complementary', { name: '캔버스 미니맵' }).evaluate(map => {
    function rect(element) {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    }
    return {
      map: rect(map),
      view: rect(document.querySelector('#policy-canvas-viewport')),
      indicator: rect(map.querySelector('.canvas-minimap-visible')),
      frames: [...map.querySelectorAll('.canvas-minimap-frame')].map(mark => ({
        marker: rect(mark),
        frame: rect(document.querySelector('.canvas-artboard[data-frame-id="' + mark.dataset.frameId + '"] .artboard-preview')),
      })),
    };
  });
}

Given('제품 화면 프레임이 있는 캔버스를 열었다', async function () {
  await launch(this, 2);
  const page = await open(this, 'screen=target');
  this.board = page.frameLocator('#board-frame');
  await this.board.getByRole('button', { name: 'HTML 닫기', exact: true }).click();
  await waitForCamera(this.board.locator('#canvas-world'));
  this.initialMap = await minimapSnapshot(this.board);
});

When('사용자가 캔버스를 이동하거나 확대·축소한다', async function () {
  const world = this.board.locator('#canvas-world');
  const viewport = await this.board.locator('#policy-canvas-viewport').boundingBox();
  await this.page.mouse.move(viewport.x + 24, viewport.y + 24);
  await this.page.mouse.wheel(350, 0);
  await waitForCamera(world);
  this.pannedMap = await minimapSnapshot(this.board);
  await this.page.getByRole('button', { name: '확대', exact: true }).click();
  await this.page.getByRole('button', { name: '확대', exact: true }).click();
  await waitForCamera(world);
  this.zoomedMap = await minimapSnapshot(this.board);
  await this.page.getByRole('button', { name: '축소', exact: true }).click();
  await waitForCamera(world);
  this.zoomedOutMap = await minimapSnapshot(this.board);
});

Then('캔버스 왼쪽 하단의 미니맵에 전체 프레임 배치를 표시하고, 현재 보이는 영역을 테두리로 표시한다. 이동하거나 배율이 바뀌면 테두리의 위치와 크기를 갱신한다', async function () {
  const { initialMap, pannedMap, zoomedMap, zoomedOutMap } = this;
  const offset = map => map.indicator.x - map.frames[0].marker.x;
  const relativeWidth = map => map.indicator.width / map.frames[0].marker.width;
  assert.ok(offset(pannedMap) > offset(initialMap) + 1,
    '미니맵의 현재 영역이 이동해야 합니다. ' + offset(initialMap) + ' → ' + offset(pannedMap) +
    ' / ' + initialMap.frames[0].frame.x + ' → ' + pannedMap.frames[0].frame.x);
  assert.ok(relativeWidth(zoomedMap) < relativeWidth(pannedMap), '확대하면 프레임에 비해 현재 영역이 작아져야 합니다.');
  assert.ok(relativeWidth(zoomedOutMap) > relativeWidth(zoomedMap), '축소하면 프레임에 비해 현재 영역이 커져야 합니다.');

  for (const { map, view, frames, indicator } of [initialMap, pannedMap, zoomedMap, zoomedOutMap]) {
    assert.equal(map.x - view.x, 16);
    assert.equal(view.y + view.height - map.y - map.height, 16);
    assert.equal(frames.length, 3);
    const scale = indicator.width / view.width;
    assert.ok(scale > 0);
    for (const { marker, frame } of frames) {
      for (const dimension of ['width', 'height']) {
        assert.ok(Math.abs(marker[dimension] - frame[dimension] * scale) < 0.1);
      }
      for (const axis of ['x', 'y']) {
        assert.ok(Math.abs(marker[axis] - indicator[axis] - (frame[axis] - view[axis]) * scale) < 0.1);
      }
    }
  }

  const world = this.board.locator('#canvas-world');
  const handle = this.board.getByRole('button', { name: '미니맵에서 캔버스 이동' });
  const before = await measure(world);
  const box = await handle.boundingBox();
  const startX = box.x + box.width / 2;
  const startY = box.y + box.height / 2;
  await this.page.mouse.move(startX, startY);
  await this.page.mouse.down();
  await this.page.mouse.move(startX + 16, startY + 10, { steps: 4 });
  await waitForCamera(world);
  const dragged = await measure(world);
  const duringDrag = await minimapSnapshot(this.board);
  await this.page.mouse.up();
  await waitForCamera(world);
  assert.equal(dragged.scale, before.scale);
  assert.ok(dragged.left < before.left && dragged.top < before.top, '박스를 오른쪽 아래로 끌면 캔버스 내용이 왼쪽 위로 이동해야 합니다.');
  assert.ok(Math.abs(duringDrag.indicator.x - zoomedOutMap.indicator.x - 16) < 1);
  assert.ok(Math.abs(duringDrag.indicator.y - zoomedOutMap.indicator.y - 10) < 1);
  assert.deepEqual(await measure(world), dragged);
  await handle.press('ArrowLeft');
  const nudged = await measure(world);
  assert.equal(nudged.scale, dragged.scale);
  assert.equal(nudged.top, dragged.top);
  assert.ok(Math.abs(nudged.left - dragged.left - 48) < 0.5);
});

When('Mac에서는 Command, Windows에서는 Ctrl을 누른 채 사용자가 위 또는 아래로 스크롤한다', async function () {
  const page = this.page;
  const boardElement = page.locator('#board-frame');
  const board = page.frameLocator('#board-frame');
  const world = board.locator('#canvas-world');
  const viewport = board.locator('#policy-canvas-viewport');
  const frame = board.locator('iframe.inline-frame');
  this.moves = [];
  for (const surface of ['embedded', 'canvas']) {
    if (surface === 'embedded') await board.frameLocator('iframe.inline-frame').getByRole('heading', { name: '대화 상세' }).waitFor();
    else {
      await board.getByRole('button', { name: 'HTML 닫기', exact: true }).click();
      await frame.waitFor({ state: 'detached' });
    }
    await waitForCamera(world);
    const boardBox = await boardElement.boundingBox();
    const client = await viewport.boundingBox();
    const target = surface === 'embedded' ? await frame.boundingBox() : client;
    const left = Math.max(client.x, target.x);
    const top = Math.max(client.y, target.y);
    const x = (left + Math.min(client.x + client.width, target.x + target.width)) / 2;
    const y = (top + Math.min(client.y + client.height, target.y + target.height)) / 2;
    assert.ok(x > left && y > top);
    for (const key of ['Meta', 'Control']) {
      for (const delta of [-65, 65]) {
        const before = await measure(world);
        const pageScale = await page.evaluate(() => devicePixelRatio);
        await page.mouse.move(x, y);
        await page.keyboard.down(key);
        try { await page.mouse.wheel(0, delta); } finally { await page.keyboard.up(key); }
        let after;
        for (let attempt = 0; attempt < 100; attempt++) {
          after = await measure(world);
          if (Math.abs(before.scale - after.scale) > 0.002) break;
          await new Promise(resolve => setTimeout(resolve, 20));
        }
        await waitForCamera(world);
        after = await measure(world);
        const badge = await board.locator('.canvas-tools output').textContent();
        this.moves.push({ delta, before, after, badge, pageScale, currentPageScale: await page.evaluate(() => devicePixelRatio),
          x: x - boardBox.x, y: y - boardBox.y });
      }
    }
  }
});

Then('위로 스크롤하면 확대하고 아래로 스크롤하면 축소한다. 커서 아래의 캔버스 위치를 유지하고 변경된 배율을 표시한다', function () {
  assert.equal(this.moves.length, 8);
  for (const { delta, before, after, badge, x, y, pageScale, currentPageScale } of this.moves) {
    assert.ok(delta < 0 ? after.scale > before.scale : after.scale < before.scale, JSON.stringify({ delta, before, after }));
    assert.ok(Math.abs(after.left + after.scale * ((x - before.left) / before.scale) - x) < 2, '가로 커서 위치 유지');
    assert.ok(Math.abs(after.top + after.scale * ((y - before.top) / before.scale) - y) < 2, '세로 커서 위치 유지');
    assert.equal(badge, Math.round(after.scale * 100) + '%');
    assert.equal(currentPageScale, pageScale);
  }
});
