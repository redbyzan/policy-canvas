import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { After, Given, When, Then, setDefaultTimeout } from '@cucumber/cucumber';
import { chromium } from 'playwright';
import { renderBoard } from '../../lib/onboard-board.mjs';
import { hash } from '../../lib/policy.mjs';
import { api, approve, fixture, sample, selectFixtureModel, unusedPort, waitForServer } from './canvas-fixture.mjs';

setDefaultTimeout(40_000);

const width = process.env.POLICY_CANVAS_UX_VIEWPORT === 'compact' ? 390 : 1440;
const revisionInput = { ...sample, title: '수정 중인 시각 기록 정책' };

After(async function () {
  await this.browser?.close();
  await Promise.all((this.projects ?? []).map(project => project.close()));
});

async function launch(world, { empty = false, design = true, offerBuild = false } = {}) {
  const port = await unusedPort();
  const project = await fixture('정책 UX 검증', 'canvas-ux-test', port);
  (world.projects ??= []).push(project);
  const sourcePath = join(project.directory, '.policy-canvas', 'state', 'project-sources.json');
  const sources = JSON.parse(await readFile(sourcePath, 'utf8'));
  if (!design) sources.designSystems = [];
  if (offerBuild) {
    sources.builds = [{ id: 'candidate', label: '연결 가능한 화면', source: '합성', directory: '../../build' }];
  }
  await writeFile(sourcePath, JSON.stringify(sources));
  if (empty) {
    const build = join(project.directory, 'build');
    const projectPath = join(build, 'project.json');
    const manifest = JSON.parse(await readFile(projectPath, 'utf8'));
    const board = renderBoard(project.name, manifest.commit, { frames: [], policies: [], specimens: [] });
    await writeFile(join(build, 'canvas.html'), board);
    await writeFile(projectPath, JSON.stringify({
      ...manifest, artifact: hash(board), canvas: { board: hash(board) }, htmlScreens: [],
    }));
  }
  const server = project.launch(port);
  await waitForServer(server, server.origin);
  return server;
}

async function newProject(server) {
  const url = server.origin + '/api/projects';
  const { revision, requestKey } = await (await fetch(url)).json();
  const response = await fetch(url, {
    method: 'POST',
    headers: { Origin: server.origin, 'Content-Type': 'application/json', 'X-Policy-Session': requestKey },
    body: JSON.stringify({ revision, name: '새 프로젝트' }),
  });
  assert.equal(response.status, 201);
  return '/p/' + (await response.json()).project.id;
}

async function open(world, server, path, query = '', prepare) {
  world.browser ??= await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  const page = await world.browser.newPage({ viewport: { width, height: 900 } });
  page.setDefaultTimeout(8_000);
  await prepare?.(page);
  assert.equal((await page.goto(server.origin + path + (query ? '/' + query : '/canvas'))).status(), 200);
  return page;
}

async function showScreenOverview(page) {
  const openInspector = page.getByRole('button', { name: '화면 검토', exact: true });
  await page.locator('#frame-empty').waitFor({ state: 'hidden' });
  if (await openInspector.isVisible()) await openInspector.click();
  await page.getByRole('complementary', { name: '대화 상세', exact: true }).waitFor();
}

const screenCreatePolicy = page => page.getByRole('button', { name: '이 화면의 정책 만들기', exact: true });
const projectCreatePolicy = page => page.getByRole('button', { name: '화면 없이 정책 시작', exact: true });
const reviewDialog = page => page.locator('#gherkin-document[open]');
const approval = page => reviewDialog(page).getByRole('button', { name: '이 버전 승인', exact: true });

function reviewQuery(digest) {
  return '?' + new URLSearchParams({ screen: 'target', panel: 'policy', draft: digest });
}

Given('프로젝트에 연결된 화면 빌드가 없다', async function () {
  this.variants = [];
  for (const offerBuild of [false, true]) {
    const server = await launch(this, { offerBuild });
    this.variants.push({ server, path: await newProject(server), offerBuild });
  }
});

When('사용자가 해당 프로젝트의 캔버스를 처음 연다', async function () {
  for (const variant of this.variants) variant.page = await open(this, variant.server, variant.path);
});

Then('화면 빌드가 연결되지 않았다고 알리고 연결할 후보가 있으면 화면 빌드 연결을, 후보가 없으면 화면 없이 정책 시작을 표시한다', async function () {
  for (const { page, path, offerBuild } of this.variants) {
    const empty = page.locator('#frame-empty');
    await empty.getByText('화면 빌드가 연결되지 않았습니다.', { exact: true }).waitFor();
    assert.equal(await empty.getByRole('link', { name: '화면 목록으로 보기' }).isVisible(), false);
    if (offerBuild) {
      await empty.getByRole('link', { name: '화면 빌드 연결', exact: true }).click();
      assert.equal(new URL(page.url()).pathname, path + '/settings');
      assert.equal(await page.locator('#setting-build').isEnabled(), true);
      await page.locator('#setting-build').selectOption('candidate');
      await page.getByRole('button', { name: '화면 버전 저장' }).click();
      await page.getByText('저장했습니다.', { exact: true }).waitFor();
      await page.getByRole('link', { name: '캔버스 열기' }).click();
      await showScreenOverview(page);
    } else {
      await empty.getByRole('button', { name: '화면 없이 정책 시작', exact: true }).click();
      await page.getByText('프로젝트 정책 · 화면 연결 전', { exact: true }).waitFor();
    }
  }
});

Given('보드는 정상적으로 열렸고 등록 화면이 없다', async function () {
  this.variants = [];
  for (const design of [false, true]) {
    const server = await launch(this, { empty: true, design });
    this.variants.push({ server, design });
  }
});

When('사용자가 해당 보드를 연다', async function () {
  for (const variant of this.variants) variant.page = await open(this, variant.server, variant.server.project);
});

Then('보드가 비어 있다고 알리고 화면 제작이 지원되면 첫 화면 만들기를, 지원되지 않으면 화면 없이 정책 시작을 표시한다', async function () {
  for (const { page, design } of this.variants) {
    const empty = page.locator('#frame-empty');
    await empty.getByText(/등록된 화면이 없습니다|보드가 비어/).waitFor();
    assert.equal(await empty.getByRole('button', { name: '다시 불러오기' }).isVisible(), false);
    if (design) {
      await empty.getByRole('button', { name: '첫 화면 만들기', exact: true }).click();
      await page.getByRole('dialog', { name: '새 화면 등록' }).getByRole('textbox', { name: '화면 이름' }).waitFor();
    } else {
      await empty.getByRole('button', { name: '화면 없이 정책 시작', exact: true }).click();
      await page.getByText('프로젝트 정책 · 화면 연결 전', { exact: true }).waitFor();
    }
  }
});

Given('사용자가 캔버스에서 화면을 선택했다', async function () {
  this.server = await launch(this);
  this.page = await open(this, this.server, this.server.project, '?screen=target');
  await showScreenOverview(this.page);
});

When('이 화면의 정책 만들기에서 AI 작성을 시작한다', async function () {
  await screenCreatePolicy(this.page).click();
  await this.page.getByRole('button', { name: 'AI와 정책 작성', exact: true }).click();
});

Then('대화와 생성된 초안에 선택한 화면의 이름과 작업 대상을 유지한다', async function () {
  await this.page.locator('#conversation-target').filter({ hasText: /^대화 상세$/ }).waitFor();
  await selectFixtureModel(this.page);
  await this.page.locator('#message').fill('P0 화면 대상 확인');
  await this.page.locator('#talk-send').click();
  await this.page.locator('#talk-propose').click();
  await this.page.locator('#ai-draft-status').getByText('초안 저장됨 · 승인 대기', { exact: true }).waitFor();
  await this.page.locator('#ai-draft-title').getByText('화면 대상 확인 정책', { exact: true }).waitFor();
  const { state } = await api(this.server);
  const conversation = Object.values(state.conversations).find(entry =>
    entry.history.some(message => message.text === 'P0 화면 대상 확인'));
  assert.equal(conversation?.frameId, 'target');
  assert.equal(conversation?.frameTitle, '대화 상세');
  assert.equal(state.screens.target.draft?.manifest.frameId, 'target');
  assert.equal(state.screens.target.draft?.title, '화면 대상 확인 정책');
});

Given('사용자가 프로젝트에서 화면 없이 정책 시작을 선택했다', async function () {
  this.server = await launch(this);
  this.page = await open(this, this.server, this.server.project, '?screen=target');
  await showScreenOverview(this.page);
  await this.page.getByRole('button', { name: '새로 등록' }).click();
  await projectCreatePolicy(this.page).click();
});

When('새 정책 작성 화면이 열린다', async function () {
  await this.page.waitForURL('**/conversations?**');
});

Then('정책의 적용 화면이 미정임을 표시하고 현재 선택한 화면에 자동으로 연결하지 않는다', async function () {
  await this.page.getByText('프로젝트 정책 · 화면 연결 전', { exact: true }).waitFor();
  const { state } = await api(this.server);
  const id = new URL(this.page.url()).searchParams.get('conversation');
  assert.equal(state.conversations[id]?.frameId, 'project:policy');
  assert.equal(state.screens.target?.draft, undefined);
});

Given('해당 화면의 새 정책 초안을 저장했고 사용자가 브라우저에서 승인할 권한이 있다', async function () {
  this.server = await launch(this);
  this.page = await open(this, this.server, this.server.project, '?screen=target');
  await showScreenOverview(this.page);
  await screenCreatePolicy(this.page).click();
  await this.page.getByRole('button', { name: '직접 초안 작성', exact: true }).click();
  const editor = this.page.locator('#policy-editor');
  for (const [key, value] of Object.entries(sample)) {
    await editor.locator('[name="' + key + '"]').fill(value);
  }
  await editor.getByRole('button', { name: '정책 초안 저장' }).click();
  await this.page.locator('#policy-status').filter({ hasText: '승인 대기' }).waitFor();
  this.draft = (await api(this.server)).state.screens.target.draft;
  assert.equal(await this.page.getByText('이 화면에 연결된 정책이 없습니다.', { exact: true }).isVisible(), false);
});

When('사용자가 해당 초안의 승인 검토를 연다', async function () {
  await this.page.locator('#read-draft').click();
});

Then('원문과 화면 이름, 승인 대기 상태, 검토할 버전과 이 버전 승인 버튼을 같은 화면에 표시한다', async function () {
  const review = reviewDialog(this.page);
  await review.getByText(sample.scenario, { exact: true }).waitFor();
  await review.getByText(/대화 상세/).first().waitFor();
  await review.getByText(/승인 대기/).first().waitFor();
  await review.getByText(new RegExp(this.draft.digest.slice(0, 8))).first().waitFor();
  assert.equal(await approval(this.page).isEnabled(), true);
});

Given('사용자가 승인 권한을 가지고 현재 초안의 원문을 열었다', async function () {
  this.server = await launch(this);
  this.draft = (await api(this.server, '/api/draft', { input: sample })).screens.target.draft;
  this.page = await open(this, this.server, this.server.project, reviewQuery(this.draft.digest), page =>
    page.route('**/api/policy-document', route => route.abort()));
  const raw = reviewDialog(this.page).locator('.policy-document-text');
  await raw.waitFor();
  assert.equal(await raw.textContent(), this.draft.source);
  assert.equal((await api(this.server)).state.screens.target.approved ?? null, null);
});

When('원문 검토 화면에서 이 버전 승인을 누른다', async function () {
  await approval(this.page).click();
});

Then('해당 버전의 승인 기록과 승인 시각을 저장하고 화면에 표시한다', async function () {
  await this.page.locator('#policy-approved-at').waitFor();
  const record = (await api(this.server)).state.screens.target.approved;
  assert.equal(record.digest, this.draft.digest);
  assert.equal(await this.page.locator('#policy-approved-version').textContent(), this.draft.digest);
  assert.equal(await this.page.locator('#policy-approved-at').getAttribute('datetime'), record.at);
  assert.ok(Number.isFinite(Date.parse(record.at)));
  await this.page.waitForFunction(() => document.activeElement.id === 'policy-doc-title');
});

Given('해당 화면의 승인본이 있고 다른 버전의 초안이 검토 대기 중이다', async function () {
  this.server = await launch(this);
  this.previous = await approve(this.server);
  this.draft = (await api(this.server, '/api/draft', { input: revisionInput })).screens.target.draft;
});

When('사용자가 해당 화면의 정책 검토를 연다', async function () {
  this.page = await open(this, this.server, this.server.project, '?screen=target&panel=policy');
});

Then('기존 승인본과 검토 대기 초안의 버전과 상태를 각각 표시하고 지금 검토하는 초안을 승인 대상으로 표시한다', async function () {
  const { page } = this;
  await page.locator('#policy-doc-status').filter({ hasText: '승인된 정책' }).waitFor();
  assert.equal(await page.locator('#policy-approved-version').textContent(), this.previous.digest);
  assert.equal(await page.locator('#policy-approved-at').getAttribute('datetime'), this.previous.at);
  await page.locator('#policy-status').filter({ hasText: '승인 대기' }).waitFor();
  await page.getByText(new RegExp(this.draft.digest.slice(0, 8))).first().waitFor();
  await page.locator('#read-draft').click();
  const review = reviewDialog(page);
  await review.getByRole('heading', { name: revisionInput.title, exact: true }).waitFor();
  await review.getByText(new RegExp(this.draft.digest.slice(0, 8))).first().waitFor();
  assert.equal(await approval(page).isEnabled(), true);
  assert.equal((await api(this.server)).state.screens.target.active.approved.digest, this.previous.digest);
});

Given('검토 링크가 가리키는 초안의 버전이 현재 초안과 다르다', async function () {
  this.server = await launch(this);
  this.outdated = (await api(this.server, '/api/draft', { input: sample })).screens.target.draft;
  this.draft = (await api(this.server, '/api/draft', { input: revisionInput })).screens.target.draft;
});

When('사용자가 이전 링크를 연다', async function () {
  this.page = await open(this, this.server, this.server.project, reviewQuery(this.outdated.digest));
});

Then('링크에 지정된 버전의 승인을 차단하고 현재 버전의 검토 링크를 표시한다', async function () {
  const { page } = this;
  const current = page.getByRole('link', { name: /현재 버전.*검토|현재.*검토/ });
  await current.waitFor();
  assert.equal(new URL(await current.getAttribute('href'), page.url()).searchParams.get('draft'), this.draft.digest);
  assert.equal(await approval(page).isVisible(), false);
  assert.equal((await api(this.server)).state.screens.target.approved ?? null, null);
  await current.click();
  await reviewDialog(page).getByRole('heading', { name: revisionInput.title, exact: true }).waitFor();
  await reviewDialog(page).getByText(new RegExp(this.draft.digest.slice(0, 8))).first().waitFor();

  const latestInput = { ...sample, title: '검토 중에 저장된 최신 정책' };
  const latest = (await api(this.server, '/api/draft', { input: latestInput })).screens.target.draft;
  await approval(page).click();
  await reviewDialog(page).getByRole('alert').filter({ hasText: '승인되지 않았습니다.' }).waitFor();
  assert.equal((await api(this.server)).state.screens.target.approved ?? null, null);
  await reviewDialog(page).getByRole('button', { name: '현재 버전 확인' }).click();
  await current.waitFor();
  assert.equal(new URL(await current.getAttribute('href'), page.url()).searchParams.get('draft'), latest.digest);

  const { inspection } = await api(this.server, '/api/inspect-draft', { digest: latest.digest });
  await api(this.server, '/api/approve', { digest: latest.digest, inspection });
  await page.reload();
  await current.click();
  await page.locator('#policy-approved-version').filter({ hasText: latest.digest }).waitFor();
  assert.equal(await approval(page).isVisible(), false);
});
