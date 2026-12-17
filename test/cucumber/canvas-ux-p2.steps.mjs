import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { After, AfterAll, BeforeAll, Given, When, Then, setDefaultTimeout } from '@cucumber/cucumber';
import { chromium } from 'playwright';
import { renderBoard } from '../../lib/onboard-board.mjs';
import { contract, documentDraftFrom, hash } from '../../lib/policy.mjs';
import { judgeObservations, renderWorkflowForm } from '../../lib/conversation-workflow.mjs';
import { openScreenCatalog } from '../../lib/screen-authoring.mjs';
import { verificationCases } from '../../lib/workflow-machine.mjs';
import { api, fixture, sample, unusedPort, waitForServer } from './canvas-fixture.mjs';

setDefaultTimeout(45_000);

const id = 'ux-p2-test';
const at = '2026-12-01T10:30:00.000Z';
const chatId = 'chat-' + '1'.repeat(32);
const prototypeId = 'proto-' + '2'.repeat(24);
const form = { title: '신청 확인', summary: '이름을 입력합니다.', label: '이름', placeholder: '이름 입력',
  submit: '신청', error: '이름을 입력하세요.', success: '신청이 끝났습니다.' };
const local = join('.policy-canvas', 'state');
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const writeJson = (path, data) => writeFile(path, JSON.stringify(data));
const observation = verificationCases.map(({ id, expected }) => ({ id, ...expected }));
const noTest = '제품 테스트 미연결';
let browser;

BeforeAll(async () => {
  browser = await chromium.launch({ channel: 'chrome' }).catch(async chromeError => {
    try { return await chromium.launch(); } catch { throw chromeError; }
  });
});
AfterAll(async () => { await browser?.close(); });

After(async function () {
  await this.page?.close();
  await this.fixture?.close();
});

async function launch(world) {
  world.server = world.fixture.launch(await unusedPort(), world.cucumber, { handoff: true });
  await waitForServer(world.server, world.server.origin);
  world.origin = world.server.origin + world.server.project;
}
function call(world, route, body) { return api(world.server, route, body); }

async function canvas(world, options = {}) {
  const params = new URLSearchParams({ screen: world.frame.id, ...options });
  await world.page.goto(world.origin + '/?' + params);
  await world.page.locator('#screen-overview').waitFor({ state: 'attached' });
  await world.page.waitForFunction(() => !document.querySelector('#screen-overview').hidden);
  const toggle = world.page.locator('#properties-toggle');
  if (await toggle.isVisible() && await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
}

async function setup(world, { layout = false, workflow = false, observed = false, cucumber = true } = {}) {
  world.cucumber = cucumber;
  world.fixture = await fixture('P2 검증 프로젝트', id, await unusedPort());
  world.root = world.fixture.directory;
  const build = join(world.root, 'build');
  const state = join(world.root, local);
  const projectFile = join(build, 'project.json');
  const boardFile = join(build, 'canvas.html');
  const project = await json(projectFile);
  const catalog = JSON.parse(/id="policy-canvas-data">([^<]*)<\/script>/.exec(await readFile(boardFile, 'utf8'))[1]);
  world.frame = catalog.frames[0];
  if (layout) {
    const html = '<!doctype html><html><head><style>:root{--space-2:8px;--space-5:20px}' +
      '#composer{margin-block-end:var(--space-5)}</style></head><body>' +
      '<form id="composer" data-a2ui-component="unad_chat_composer"><input aria-label="메시지"></form>' +
      '<div id="followups"></div><button id="policy-demo-complete">완료</button><script>' +
      'const followups = document.querySelector("#followups");' +
      'function message(role, content) {' +
      '  const row = document.createElement("article");' +
      '  row.dataset.role = role;' +
      '  const body = document.createElement("p");' +
      '  body.className = "live-message-body";' +
      '  body.textContent = content;' +
      '  row.append(body);' +
      '  followups.append(row);' +
      '}' +
      'document.querySelector("#composer").onsubmit = event => {' +
      '  event.preventDefault();' +
      '  localStorage.setItem("unad-chat-experiment.session", "fixture");' +
      '  message("user", event.target.querySelector("input").value);' +
      '};' +
      'document.querySelector("#policy-demo-complete").onclick = event => {' +
      '  event.target.disabled = true;' +
      '  message("assistant", "합성 답변");' +
      '};</script></body></html>';
    world.frame = { ...world.frame, id: 'layout', component: contract.component, html: false, artifact: hash(html) };
    const board = renderBoard(project.name, project.commit, { ...catalog, frames: [world.frame, ...catalog.frames] });
    Object.assign(project, { artifact: hash(html), offlineHandoff: { frameId: 'layout' }, designEdit: {
      frameId: 'layout', component: contract.component, domId: 'composer', label: '메시지 입력창',
      property: 'margin-block-end', baseline: '--space-5', spacing: { '--space-2': 8, '--space-5': 20 },
    }, canvas: { board: hash(board), demo: hash(html) } });
    const sourceFile = join(state, 'project-sources.json');
    const sources = await json(sourceFile);
    sources.designSystems[0].editContract = 'edit-contract.json';
    await Promise.all([writeJson(projectFile, project), writeFile(boardFile, board),
      writeFile(join(build, 'chat.html'), html), writeFile(join(build, 'chat-demo.html'), html),
      writeJson(sourceFile, sources), writeJson(join(state, 'edit-contract.json'), project.designEdit)]);
  }
  world.stateFile = join(state, 'onboarded-projects', id, 'workspace.json');
  await mkdir(join(world.stateFile, '..'), { recursive: true });
  world.draft = documentDraftFrom(sample, project, world.frame);
  const snapshot = { revision: 1, screens: { [world.frame.id]: { history: [], draft: world.draft,
    approved: { digest: world.draft.digest, at } } } };
  const baselineCli = process.env.POLICY_CANVAS_WORKFLOW_SQLITE_BASELINE;
  if (workflow) {
    const design = openScreenCatalog(await readFile(join(state, 'catalog.json'), 'utf8'),
      await readFile(join(state, 'theme.css'), 'utf8'), { id: 'fixture', label: '테마', source: '합성', version: '1' });
    const baseline = baselineCli && await import(new URL('../lib/conversation-workflow.mjs', pathToFileURL(baselineCli)));
    const { sha256: artifact } = baseline ? baseline.renderWorkflowForm(form, design, true)
      : renderWorkflowForm(form, design, true, observed ? 'previous-live' : false);
    world.prototypeArtifact = artifact;
    const version = { draftDigest: world.draft.digest, artifact };
    const receipt = { id: prototypeId, title: form.title, frameId: world.frame.id };
    snapshot.prototypes = { [prototypeId]: { ...receipt, ...version, form, conversationId: chatId, registeredAt: at } };
    snapshot.conversations = { [chatId]: {
      id: chatId, frameId: world.frame.id, frameTitle: world.frame.title, updatedAt: at, history: [],
      workflowPolicy: { title: world.draft.title, source: world.draft.source, digest: hash(world.draft.source) },
      screenReceipt: { id: world.frame.id, title: world.frame.title }, prototypeReceipt: receipt,
    } };
    if (observed) {
      const report = { ...judgeObservations(observation, at), prototypeId, version };
      Object.assign(snapshot.conversations[chatId], { prototypeVerification: report, prototypeVerifications: [report] });
    }
  }
  await writeJson(world.stateFile, snapshot);
  if (workflow && baselineCli) {
    const migration = spawnSync(process.execPath, [baselineCli, 'storage', 'migrate'], {
      cwd: world.root, encoding: 'utf8', timeout: 10_000,
    });
    assert.equal(migration.status, 0, migration.stderr);
  }
  await launch(world);
  if (observed) {
    const { state: stored } = await call(world);
    assert.deepEqual(stored.conversations[chatId].prototypeVerifications, snapshot.conversations[chatId].prototypeVerifications);
    assert.deepEqual(stored.conversations[chatId].prototypeReceipt, snapshot.conversations[chatId].prototypeReceipt);
  }
  const width = process.env.POLICY_CANVAS_UX_VIEWPORT === 'compact' ? 390 : 1440;
  world.page = await browser.newPage({ viewport: { width, height: 900 } });
  world.page.setDefaultTimeout(8_000);
}

async function connectTests(world) {
  const root = world.root;
  await mkdir(join(root, 'policies'), { recursive: true });
  await Promise.all([
    symlink(fileURLToPath(new URL('../../node_modules', import.meta.url)), join(root, 'node_modules'), 'dir'),
    writeFile(join(root, 'policies/target.feature'), world.draft.source),
    writeFile(join(root, 'product.mjs'), 'export const screen = true;\n'),
    writeFile(join(root, 'product.test.mjs'), "import { test } from 'node:test';\ntest('shows screen', () => {});\n"),
    writeFile(join(root, 'product.steps.mjs'), `import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { Given, When, Then, Before } from '@cucumber/cucumber';
if (existsSync('abort-run')) throw new Error('fixture runner unavailable');
Before(async () => {
  if (!existsSync('delay-run')) return;
  const { writeFile } = await import('node:fs/promises');
  await writeFile('started-run', '');
  while (!existsSync('finish-run')) await new Promise(resolve => setTimeout(resolve, 25));
});
Given(${JSON.stringify(sample.given)}, () => {});
When(${JSON.stringify(sample.when)}, () => {});
Then(${JSON.stringify(sample.then)}, () => assert.equal(existsSync('fail-check'), false));
`),
  ]);
  const git = args => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  assert.equal(git(['init', '--quiet']).status, 0);
  assert.equal(git(['-c', 'user.name=Canvas Test', '-c', 'user.email=canvas@example.test', '-c', 'commit.gpgsign=false',
    'commit', '--quiet', '--allow-empty', '-m', '검증 기준']).status, 0);
  const baseCommit = git(['rev-parse', 'HEAD']).stdout.trim();
  world.mapping = { policyFile: 'policies/target.feature', policySha256: hash(world.draft.source), scenario: sample.scenario, baseCommit,
    implementation: [{ path: 'product.mjs', anchor: 'export const screen', lines: 1 }],
    checks: [{ path: 'product.test.mjs', test: 'shows screen' }], cucumber: { support: ['product.steps.mjs'] } };
  await writeJson(join(root, 'policies/implementations.json'), { version: 1, projects: { [id]: [world.mapping] } });
}

function runNode(world) {
  const cli = fileURLToPath(new URL('../../scripts/policy-canvas.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [cli, 'verify-implementation', '--project', id], { cwd: world.root, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
}
const byId = (world, name) => world.page.locator('#' + name);
async function textAt(world, name, text) {
  await byId(world, name).filter({ hasText: text }).waitFor();
}
async function details(world) {
  await byId(world, 'open-product-tests').click();
  const dialog = world.page.locator('#implementation-dialog[open]');
  await dialog.locator('.implementation-policy').first().waitFor();
  return dialog;
}
const productStatus = (world, text) => textAt(world, 'overview-product-tests', text);
async function prototype(world) {
  await byId(world, 'open-prototype').click();
  await byId(world, 'run-workflow-prototype').click();
  await world.page.frameLocator('#workflow-prototype-frame').locator('#workflow-submit').waitFor();
  const src = await byId(world, 'workflow-prototype-frame').getAttribute('src');
  const response = await fetch(new URL(src, world.origin + '/'));
  assert.equal(response.status, 200);
  assert.equal(hash(await response.text()), world.prototypeArtifact);
}
async function currentApproval(world) {
  const { state } = await call(world);
  const { digest } = state.screens[world.frame.id].draft;
  const frameId = world.frame.id;
  const { inspection } = await call(world, '/api/inspect-draft', { frameId, digest });
  return call(world, '/api/approve', { frameId, digest, inspection });
}

Given('사용자가 캔버스에서 화면을 선택했다', async function () {
  await setup(this);
  await connectTests(this);
  await canvas(this);
});
Then('화면 요약에서 {string}, {string}, {string}를 각각 확인할 수 있다', async function (design, prototype, product) {
  for (const name of [design, prototype, product]) await byId(this, 'screen-overview').getByRole('heading', { name, exact: true }).waitFor();
});
Then('선택한 화면에서 제공하는 작업은 해당 이름으로 열 수 있다', async function () {
  this.dialog = await details(this);
  await this.dialog.getByRole('heading', { name: '제품 테스트', exact: true }).waitFor();
});
Then('제품 테스트 상세에서 기존 구현 코드, 코드 변경분, 연결된 테스트를 확인할 수 있다', async function () {
  await this.dialog.getByText('구현 코드', { exact: true }).click();
  await this.dialog.getByText('추가된 파일 · product.mjs', { exact: true }).click();
  await this.dialog.getByText('+export const screen = true;', { exact: false }).waitFor();
  await this.dialog.getByLabel('연결된 테스트').getByText('product.test.mjs · shows screen').waitFor();
});

Given('선택한 화면에 적용 전 편집 시안이 있다', async function () {
  await setup(this, { layout: true });
  const { frameEditor } = await call(this);
  assert.ok(frameEditor);
  const snapshot = await json(this.stateFile);
  snapshot.screens.layout.screenEdit = { artifact: frameEditor.artifact, designRevision: frameEditor.designRevision,
    history: [], preview: '--space-2' };
  await this.server.stop();
  await writeJson(this.stateFile, snapshot);
  const baselineCli = process.env.POLICY_CANVAS_AREA_SQLITE_BASELINE;
  if (baselineCli) {
    const migration = spawnSync(process.execPath, [baselineCli, 'storage', 'migrate'], {
      cwd: this.root, encoding: 'utf8', timeout: 10_000,
    });
    assert.equal(migration.status, 0, migration.stderr);
  }
  await launch(this);
  assert.deepEqual((await call(this)).state.screens.layout.screenEdit, snapshot.screens.layout.screenEdit);
  await canvas(this);
});
When('사용자가 {string}를 열어 변경 영역을 확인한다', async function (label) {
  await this.page.getByRole('button', { name: label, exact: true }).click();
  await this.page.frameLocator('#board-frame').locator('iframe[src*="view=design"]').waitFor();
  const toggle = byId(this, 'properties-toggle');
  if (await toggle.isVisible() && await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
});
Then('기준 화면과 편집 시안, 바뀐 영역과 적용 여부가 구분되어 표시된다', async function () {
  await textAt(this, 'design-preview-description', '메시지 입력창');
  await textAt(this, 'design-preview-description', '기준 화면 20px · 편집 시안 8px');
  await textAt(this, 'design-preview-status', '적용 전');
});
When('사용자가 기존 적용 동작을 실행한다', async function () {
  await byId(this, 'edit-design-preview').click();
  await byId(this, 'screen-edit-compare').click();
  await textAt(this, 'screen-edit-status', '기준 화면');
  await byId(this, 'screen-edit-compare').click();
  await byId(this, 'screen-edit-apply').click();
  await byId(this, 'confirm-screen-change').click();
  await textAt(this, 'screen-edit-status', '적용됨');
  await byId(this, 'tab-screen').click();
});
Then('편집 시안의 적용 상태가 갱신된다', async function () {
  await textAt(this, 'design-preview-status', '적용됨');
});
Then('정책 승인과 제품 테스트에 새 기록이 생기지 않는다', async function () {
  assert.deepEqual((await call(this)).state.screens.layout.approved, { digest: this.draft.digest, at });
  await productStatus(this, noTest);
});

Given('선택한 화면에 실행 프로토타입이 있고 현재 버전의 검수 기록이 없다', async function () {
  await setup(this, { workflow: true });
  await canvas(this);
});
When('사용자가 실행 프로토타입을 열어 조작한다', async function () {
  await prototype(this);
  const retry = byId(this, 'workflow-graph').locator('button[data-edge="retry"]');
  await retry.click();
  assert.equal(await retry.getAttribute('aria-pressed'), 'true');
  assert.equal(await retry.evaluate(button => button === document.activeElement), true);
  const valid = byId(this, 'workflow-case-results').locator('[data-case="valid"] button');
  await valid.click();
  assert.equal(await valid.getAttribute('aria-pressed'), 'true');
  await this.page.frameLocator('#workflow-prototype-frame').locator('#workflow-submit').click();
});
Then('검수 상태는 {string}로 유지된다', async function (label) {
  await textAt(this, 'workflow-run-status', label);
  assert.equal((await call(this)).state.conversations[chatId].prototypeVerification, undefined);
});
Then('생성된 합성 동작에는 {string}이 표시된다', async function (label) {
  await textAt(this, 'workflow-dialog-meta', label);
});
When('기존 검수 조건을 충족한 사용자가 관찰 결과를 저장한다', async function () {
  await byId(this, 'verify-workflow-prototype').click();
});
Then('{string} 또는 {string}가 수동 관찰 결과로 기록된다', async function (pass, fail) {
  await textAt(this, 'workflow-run-status', pass);
  assert.equal((await call(this)).state.conversations[chatId].prototypeVerification.passed, true);
  await call(this, '/api/conversation-workflow', { action: 'run-verification', conversationId: chatId,
    prototypeId, observations: observation.map(value => value.id === 'valid' ? { ...value, complete: false } : value) });
  await canvas(this);
  await prototype(this);
  await textAt(this, 'workflow-run-status', fail);
});
Then('기록에서 실행 프로토타입 버전, 연결된 정책 버전과 확인 시각을 확인할 수 있다', async function () {
  const report = (await call(this)).state.conversations[chatId].prototypeVerification;
  await byId(this, 'close-workflow-dialog').click();
  await this.page.waitForFunction(() => document.activeElement?.id === 'run-workflow-prototype');
  await textAt(this, 'workflow-prototype-summary', report.version.draftDigest.slice(0, 8));
  await textAt(this, 'workflow-prototype-summary', report.version.artifact.slice(0, 8));
  await textAt(this, 'workflow-prototype-summary', /\d{4}/);
});
Then('정책 카드에는 정책 승인 상태만 표시되며 제품 테스트 판정은 그대로 유지된다', async function () {
  await byId(this, 'tab-policy').click();
  await textAt(this, 'policy-doc-status', '승인된 정책');
  await byId(this, 'tab-screen').click();
  await productStatus(this, noTest);
});

Given('정책 버전과 실행 프로토타입 버전에 연결된 검수 기록이 있다', async function () {
  await setup(this, { workflow: true, observed: true });
});
When('둘 중 하나가 바뀌어 기존 기록과 일치하지 않는다', async function () {
  await call(this, '/api/draft', { input: { ...sample, then: '새 정책의 결과를 표시한다' } });
  await canvas(this);
});
Then('현재 버전 상태에 {string}가 표시된다', async function (label) {
  await textAt(this, 'overview-prototype-summary', label);
});
Then('해당 대화에 보관된 최근 최대 20건의 관찰 이력에서 이전 결과와 버전, 확인 시각을 확인할 수 있다', async function () {
  await byId(this, 'open-prototype').click();
  await byId(this, 'workflow-prototype-chat').click();
  await byId(this, 'workflow-review-history').locator('summary').first().click();
  await textAt(this, 'workflow-review-history-list', '프로토타입 관찰 통과');
  await textAt(this, 'workflow-review-history-list', this.draft.digest.slice(0, 8));
  await textAt(this, 'workflow-review-history-list', /2026/);
});
Then('기존 검수 조건을 충족하면 현재 버전을 다시 검수할 수 있다', async function () {
  await currentApproval(this);
  const flow = (action, fields = {}) => call(this, '/api/conversation-workflow',
    { action, model: 'fixture-model', conversationId: chatId, ...fields });
  const { state } = await flow('prepare-prototype');
  const next = state.conversations[chatId].prototypeProposal.id;
  await flow('register-prototype', { prototypeId: next });
  await flow('run-verification', { prototypeId: next, observations: observation });
  assert.equal((await call(this)).state.conversations[chatId].prototypeVerifications.length, 2);
});

Given('사용자가 PM 검토 시범 또는 오프라인 전달용 프로토타입을 열었다', async function () {
  await setup(this, { layout: true });
  await canvas(this, { review: 'pm' });
});
When('사용자가 검토 시범을 실행하거나 전달용 수동 확인을 기록한다', async function () {
  await byId(this, 'pm-source-details').locator('summary').click();
  await byId(this, 'pm-source').getByText(/전송한 메시지와 답변을 같은 대화에서 확인한다/).first().waitFor();
  assert.match(await byId(this, 'pm-policy-version').textContent(), /^[a-f0-9]{8}$/);
  await byId(this, 'pm-compare').click();
  await byId(this, 'pm-after').locator('xpath=self::*[not(@disabled)]').waitFor();
  await byId(this, 'pm-after').click();
  await byId(this, 'pm-after').locator('xpath=self::*[@aria-pressed="true"]').waitFor();
  await textAt(this, 'pm-build-label', '비교용 시안 · 아래 여백 8px');
  await byId(this, 'pm-before').click();
  await byId(this, 'pm-before').locator('xpath=self::*[@aria-pressed="true"]').waitFor();
  await byId(this, 'pm-close-compare').click();
  await byId(this, 'pm-compare').waitFor();
  const board = this.page.frameLocator('#board-frame');
  const exercise = async mode => {
    const frame = board.frameLocator('iframe[src*="pm=' + mode + '"]');
    const input = frame.getByRole('textbox', { name: '메시지' });
    await input.fill('시범 메시지');
    await input.press('Enter');
    const toggle = byId(this, 'properties-toggle');
    if (await toggle.isVisible() && await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
    await textAt(this, 'pm-message-step', '표시 확인');
    await textAt(this, 'pm-answer-step', mode === 'send' ? '표시 확인' : '미확인');
    await byId(this, 'pm-close-run').click();
    await board.locator('iframe[src*="pm=' + mode + '"]').waitFor({ state: 'detached' });
  };
  await byId(this, 'pm-run').click();
  await exercise('send');
  await byId(this, 'pm-review').locator('.pm-examples summary').click();
  await byId(this, 'pm-no-reply').click();
  await exercise('no-reply');
  this.pmBadge = await byId(this, 'pm-review').locator('.badge').textContent();
  await canvas(this);
  await byId(this, 'open-prototype').click();
  await byId(this, 'handoff-review-open').click();
  await this.page.frameLocator('#handoff-review-frame').locator('#composer').waitFor();
  await byId(this, 'handoff-review-observed').fill('메시지 영역을 확인했습니다.');
  await byId(this, 'handoff-review-finish').click();
  await this.page.locator('#handoff-review-dialog[open]').waitFor({ state: 'hidden' });
});
Then('각각 {string} 또는 {string}으로 표시된다', async function (pm, handoff) {
  assert.equal(this.pmBadge, pm);
  await byId(this, 'handoff-review').getByRole('heading', { name: handoff }).waitFor();
  await textAt(this, 'handoff-review-record', '수동 확인 기록');
});
Then('제품 테스트 결과가 생성되거나 변경되지 않는다', async function () {
  const { state } = await call(this);
  assert.ok(state.screens.layout.handoffReview);
  await byId(this, 'tab-screen').click();
  await productStatus(this, noTest);
});
Then('개발 요청 상세에 {string}의 포함 여부가 기존 판정에 따라 표시된다', async function (label) {
  await byId(this, 'tab-policy').click();
  await byId(this, 'send-development-request').click();
  await textAt(this, 'development-request-verification', label + ' 미포함');
});

Given('사용자가 선택한 화면의 제품 테스트를 확인한다', async function () {
  await setup(this, { cucumber: false });
  await canvas(this);
});
Then('현재 정책 시나리오에 등록된 제품 테스트가 없으면 {string}이 표시된다', async function (label) {
  await productStatus(this, label);
  const dialog = await details(this);
  await dialog.getByRole('heading', { name: sample.scenario }).waitFor();
  await dialog.getByRole('button', { name: '닫기', exact: true }).click();
});
Then('이전 정책 버전의 연결을 확인할 수 있으면 정책 변경 후 재연결이 필요하다고 표시된다', async function () {
  await connectTests(this);
  const state = await call(this, '/api/draft', { input: { ...sample, then: '새 버전이 표시된다' } });
  await canvas(this);
  await productStatus(this, '정책 변경 후 재연결 필요');
  this.draft = state.screens.target.draft;
});
Then('등록된 테스트의 현재 버전에 판정이 없으면 {string}이 표시된다', async function (label) {
  this.mapping.policySha256 = hash(this.draft.source);
  await writeJson(join(this.root, 'policies/implementations.json'), { version: 1, projects: { [id]: [this.mapping] } });
  await writeFile(join(this.root, 'policies/target.feature'), this.draft.source);
  await canvas(this);
  await productStatus(this, label);
});
Then('실행할 수 없는 경우 이유와 필요한 조치가 함께 표시되며 개발 완료 전의 결과 공개 조건은 유지된다', async function () {
  const dialog = await details(this);
  await dialog.getByText('실행 불가 · 이 프로젝트에서 로컬 Cucumber 실행이 꺼져 있습니다.').waitFor();
  assert.equal(await dialog.getByRole('button', { name: 'Cucumber 테스트 실행' }).count(), 0);
});

Given('한 시나리오에 Node.js 연결 검증과 Cucumber가 등록되어 있다', async function () {
  await setup(this);
  await connectTests(this);
  runNode(this);
  await canvas(this);
});
When('사용자가 제품 테스트 상세를 연다', async function () { this.dialog = await details(this); });
Then('두 검증의 판정이 각각 표시되고 판정이 있으면 해당 버전과 확인 시각이 함께 표시된다', async function () {
  const runner = name => this.dialog.locator('.implementation-test').filter({ has: this.page.getByRole('heading', { name, exact: true }) });
  await runner('Node.js 연결 검증').getByText(/제품 테스트 통과 · 버전 [a-f0-9]{8} · \d{4}/).waitFor();
  await runner('Cucumber').getByText(/제품 테스트 미실행/).waitFor();
});
Then('Node.js 연결 검증은 기존 CLI에서 실행할 수 있고 Cucumber는 기존 실행 조건을 충족할 때 캔버스에서 실행할 수 있다', async function () {
  await this.dialog.getByText('npm exec -- policy-canvas verify-implementation --project ' + id).waitFor();
  await this.dialog.getByRole('button', { name: 'Cucumber 테스트 실행' }).waitFor();
});
Then('요약의 {string}는 등록된 검증이 모두 현재 버전에서 통과했을 때만 표시된다', async function (label) {
  await textAt(this, 'implementation-status', '제품 테스트 미실행');
  await this.dialog.getByRole('button', { name: 'Cucumber 테스트 실행' }).click();
  await textAt(this, 'implementation-status', label);
  await this.page.waitForFunction(() => document.activeElement?.matches('#implementation-evidence button[data-run-scenario]:enabled'));
  await this.dialog.getByRole('button', { name: '닫기', exact: true }).click();
  await productStatus(this, label);
});

Given('현재 버전에 연결된 테스트의 실행 조건이 충족됐다', async function () {
  await setup(this);
  await connectTests(this);
  await canvas(this);
  this.dialog = await details(this);
});
When('등록된 테스트가 실패 판정을 반환한다', async function () {
  await writeFile(join(this.root, 'fail-check'), '');
  await this.dialog.getByRole('button', { name: 'Cucumber 테스트 실행' }).click();
});
Then('해당 검증에 {string}와 판정 시각이 표시된다', async function (label) {
  await this.dialog.getByText(new RegExp(label + ' · 버전 [a-f0-9]{8} · ')).waitFor();
});
When('실행 오류나 실행 중 버전 변경으로 유효한 판정을 받지 못한다', async function () {
  await writeFile(join(this.root, 'abort-run'), '');
  await this.dialog.getByRole('button', { name: 'Cucumber 테스트 실행' }).click();
});
Then('마지막 실행 시도에 {string}와 원인이 표시된다', async function (label) {
  await this.dialog.locator('.implementation-test').getByText(new RegExp(label + ' · Cucumber를 실행하지 못했습니다')).waitFor();
});
Then('같은 버전의 기존 판정이 있으면 결과와 판정 시각이 따로 표시된다', async function () {
  await this.dialog.getByText(/제품 테스트 실패 · 버전 [a-f0-9]{8} · /).waitFor();
  await textAt(this, 'implementation-status', '제품 테스트 실패');
  await textAt(this, 'implementation-status', '제품 테스트 실행 오류');
  await canvas(this);
  const reopened = await details(this);
  await reopened.locator('.implementation-test').getByText(/제품 테스트 실행 오류/).waitFor();
  await reopened.getByText(/제품 테스트 실패 · 버전 [a-f0-9]{8} · /).waitFor();
  await rm(join(this.root, 'abort-run'));
  await writeFile(join(this.root, 'delay-run'), '');
  await reopened.getByRole('button', { name: 'Cucumber 테스트 실행' }).click();
  let started = false;
  try {
    for (let index = 0; index < 200 && !started; index++) {
      started = await readFile(join(this.root, 'started-run')).then(() => true, () => false);
      if (!started) await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.ok(started, 'Cucumber started before the implementation changed');
    await writeFile(join(this.root, 'product.mjs'), 'export const screen = false;\n');
  } finally {
    await writeFile(join(this.root, 'finish-run'), '');
  }
  await reopened.getByText(/제품 테스트 실행 오류 · 검증 중 구현 또는 테스트가 바뀌었습니다.*실행 당시 버전/).waitFor();
  await canvas(this);
  await (await details(this)).getByText(/제품 테스트 실행 오류 · 검증 중 구현 또는 테스트가 바뀌었습니다.*실행 당시 버전/).waitFor();
});

Given('제품 테스트 판정이 해당 시나리오, 정책 버전과 테스트 버전에 연결돼 저장되어 있다', async function () {
  await setup(this);
  await connectTests(this);
  runNode(this);
  this.store = join(this.root, '.policy-canvas', 'implementation-receipts.json');
  const document = await json(this.store);
  this.oldVersion = Object.keys(document.projects[id])[0];
  this.legacy = 'f'.repeat(64);
  document.projects[id][this.legacy] = { status: 'failed', checkedAt: at };
  await writeJson(this.store, document);
});
When('정책, 연결된 구현 코드 또는 테스트 입력이 바뀌어 기록의 버전과 일치하지 않는다', async function () {
  await writeFile(join(this.root, 'product.mjs'), 'export const screen = false;\n');
  await canvas(this);
});
Then('현재 버전에는 조건에 따른 미연결 또는 미실행 상태가 표시된다', async function () {
  await productStatus(this, '제품 테스트 미실행');
  this.dialog = await details(this);
});
Then('이전 판정은 결과, 버전, 확인 시각과 함께 {string}으로 표시된다', async function (label) {
  await this.dialog.getByText(label + ' · 1건', { exact: true }).click();
  await this.dialog.getByText(new RegExp(label + ' · 제품 테스트 통과 · 테스트 ' + this.oldVersion.slice(0, 8) + ' · 정책 ')).waitFor();
});
Then('시나리오를 식별할 수 없는 기존 기록은 보존되며 현재 테스트 버전과 지문이 일치할 때 표시된다', async function () {
  assert.equal((await json(this.store)).projects[id][this.legacy].status, 'failed');
  assert.equal(await this.dialog.getByText(this.legacy.slice(0, 8), { exact: false }).count(), 0);
});
Then('연결과 실행 조건이 충족되면 현재 버전을 실행하고 그 결과를 확인할 수 있다', async function () {
  runNode(this);
  await this.dialog.getByRole('button', { name: 'Cucumber 테스트 실행' }).click();
  await textAt(this, 'implementation-status', '제품 테스트 통과');
  const records = (await json(this.store)).projects[id];
  assert.equal(Object.keys(records).length, 3);
  assert.equal(records[this.oldVersion].status, 'passed');
  assert.equal(records[this.legacy].status, 'failed');
});

Given('기존 정책 승인과 개발 요청의 상태 및 이력이 저장되어 있다', async function () {
  await setup(this);
  const { version } = await call(this, '/api/development-request-preview', { digest: this.draft.digest });
  const { request } = await call(this, '/api/development-request-send', { digest: this.draft.digest, version });
  this.requestId = request.id;
  this.before = await json(this.stateFile);
});
When('사용자가 새 표시로 화면을 열고 각 상세에 들어간다', async function () {
  await canvas(this);
  await byId(this, 'tab-policy').click();
  await textAt(this, 'policy-doc-status', '승인된 정책');
  await this.page.goto(this.origin + '/work?request=' + this.requestId);
  await byId(this, 'request-detail').getByText(this.requestId, { exact: true }).waitFor();
});
Then('기존 승인과 개발 요청의 식별자, 버전, 상태, 시각과 이력이 유지된다', async function () {
  const current = await json(this.stateFile);
  assert.deepEqual(current.screens.target.approved, this.before.screens.target.approved);
  assert.deepEqual(current.developmentRequests, this.before.developmentRequests);
  assert.deepEqual(current.developmentRequestHistory, this.before.developmentRequestHistory);
});
Then('기존 승인과 개발 요청의 저장 형식 및 작성·전송·개발 승인·수동 확인 조건이 유지된다', async function () {
  const { request } = await call(this, '/api/development-request-preview', { digest: this.draft.digest });
  assert.equal(request.id, this.requestId);
  await assert.rejects(call(this, '/api/handoff-review-start', { digest: this.draft.digest }), /오프라인|등록/);
});
