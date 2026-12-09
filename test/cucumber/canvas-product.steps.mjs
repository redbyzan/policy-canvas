import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { After, Given, When, Then, setDefaultTimeout } from '@cucumber/cucumber';
import { chromium } from 'playwright';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { api, approve, fixture, unusedPort, waitForServer } from './canvas-fixture.mjs';

setDefaultTimeout(30_000);

After(async function () {
  await this.browser?.close();
  await Promise.all((this.fixtures ?? []).map(project => project.close()));
});

async function project(world, name, id, port) {
  const directory = await fixture(name, id, port);
  (world.fixtures ??= []).push(directory);
  return directory;
}

async function launch(world) {
  const directory = await project(world);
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
