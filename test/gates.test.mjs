import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { get } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AstBuilder, GherkinClassicTokenMatcher, Parser, compile } from '@cucumber/gherkin';
import { IdGenerator } from '@cucumber/messages';
import { contract, hash } from '../lib/policy.mjs';
import { isHtmlAreaPatch } from '../lib/composer-edit.mjs';
import { reviewPrototypeUrl } from '../lib/review-prototype.mjs';
import { reviewScreenChange } from '../apps/api/dist/screen-change.js';

const editRule = { frameId: 'layout', component: contract.component, domId: 'composer', label: '메시지 입력창',
  property: 'margin-block-end', baseline: '--space-5', spacing: { '--space-2': 8, '--space-5': 20 } };
const headerRule = { frameId: 'layout', component: 'chat_header', selector: 'header.app-bar', label: '대화 헤더',
  property: 'padding-inline', baseline: '--space-5' };
const frontendSkill = (await readFile(new URL('../skills/frontend-design/SKILL.md', import.meta.url), 'utf8')).trim();

test('area patch validation preserves CSS token values and refuses backslashes', () => {
  assert.equal(isHtmlAreaPatch({ styles: { 'padding-left': 'var(--space-2)' } }), true);
  assert.equal(isHtmlAreaPatch({ styles: { 'padding-left': '\\31px' } }), false);
});

async function confirmScreenChange(send, route, payload) {
  const preview = await send('screen-change-preview', { ...payload, operation: '/api/' + route });
  assert.equal(preview.status, 200, await preview.clone().text());
  const { version, change, policyOptions } = await preview.json();
  assert.match(version, /^[a-f0-9]{64}$/);
  assert.ok(change.scope.length);
  const policy = policyOptions?.find(item => item.linked) ?? policyOptions?.[0];
  return send(route, { ...payload, reviewVersion: version, ...(policy && { policyId: policy.id, policyDigest: policy.digest }) });
}

async function withServer(run, { multiple = false, editable = false, handoff = false, reviewPrototypes, htmlScreen, policyMarkdown,
  configure = async () => {} } = {}) {
  const state = await mkdtemp(join(tmpdir(), 'policy-canvas-test-'));
  const project = join(state, 'fixture');
  const content = (editable ? '<style>:root{--space-2:8px;--space-5:20px;--other-gap:12px}</style>' +
    '<header class="app-bar"></header><form id="composer" data-a2ui-component="unad_chat_composer"></form>' : '') + '<script></script>';
  const html = handoff ? '<!doctype html><html><head></head><body>' + content + '</body></html>' : content;
  const catalog = { frames: [
    { id: 'target', title: '모바일 AI FDE', surface: 'AI FDE', capture: true, policyIds: [] },
    { id: 'reference', title: '일반 챗봇', surface: '일반 챗봇', policyIds: ['chat-scroll'] },
  ], policies: [
    { id: 'chat-scroll', title: '채팅 읽기 위치', markdown: policyMarkdown ?? '읽던 위치를 유지한다.', source: 'policies/chat-scroll.feature', scenarios: [] },
  ] };
  if (editable) catalog.frames.push({ id: 'layout', title: '공용 대화 레이아웃', surface: '일반 챗봇',
    component: contract.component, policyIds: ['chat-scroll'] });
  if (htmlScreen) Object.assign(catalog.frames[0], { html: true, artifact: hash(htmlScreen) });
  const writeProject = async (directory, data, withDemo = true) => {
    const canvas = '<script type="application/json" id="policy-canvas-data">' + JSON.stringify(data) + '</script>';
    await mkdir(directory);
    await Promise.all([
      writeFile(join(directory, 'project.json'), JSON.stringify({ commit: 'a'.repeat(40), artifact: hash(html), contract,
        reviewPrototypes,
        htmlScreens: htmlScreen ? [{ frameId: 'target', sha256: hash(htmlScreen) }] : undefined,
        offlineHandoff: handoff ? { frameId: 'layout' } : undefined,
        designEdit: editable ? { ...editRule, regions: [headerRule] } : undefined,
        canvas: { board: hash(canvas), ...(withDemo ? { demo: hash(html) } : {}) } })),
      writeFile(join(directory, 'canvas.html'), canvas),
      ...(htmlScreen ? [writeFile(join(directory, 'screen-target.html'), htmlScreen)] : []),
      ...(withDemo ? [writeFile(join(directory, 'chat.html'), html), writeFile(join(directory, 'chat-demo.html'), html)] : []),
    ]);
  };
  const registry = join(state, 'registry.json');
  const env = { ...process.env };
  delete env.POLICY_CANVAS_PROJECTS;
  if (handoff) env.POLICY_CANVAS_LOCAL_HANDOFF = '1';
  await configure(state, env);
  await writeProject(project, catalog);
  if (multiple) {
    await writeProject(join(state, 'canvas'), {
      frames: [{ ...catalog.frames[0], title: '캔버스 작업 화면' }, ...(editable ? [catalog.frames.at(-1)] : [])],
      policies: [{ id: 'canvas-project', title: '프로젝트 연결', markdown: '프로젝트를 전환한다.', scenarios: [] }],
    }, editable);
    await writeFile(registry, JSON.stringify([
      { id: 'policy-canvas', name: '정책 캔버스', repository: 'redbyzan/policy-canvas', directory: 'canvas' },
    ]));
    env.POLICY_CANVAS_PROJECTS = registry;
    const canvasState = join(state, 'projects', 'policy-canvas');
    await mkdir(canvasState, { recursive: true });
    await writeFile(join(canvasState, 'workspace.json'), JSON.stringify({
      revision: 0, screens: { target: { history: [{ role: 'user', text: '합성 캔버스 대화' }] } },
    }));
  }
  const listener = createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  const child = spawn(process.execPath, ['server.mjs'], {
    env: { ...env, POLICY_CANVAS_PORT: String(port), POLICY_CANVAS_STATE: state, POLICY_CANVAS_PROJECT: project },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  try {
    await Promise.race([once(child.stdout, 'data'), once(child, 'exit').then(() => { throw new Error('서버가 시작되지 않았습니다.'); })]);
    const origin = 'http://127.0.0.1:' + port;
    const getWorkspace = async () => (await fetch(origin + '/api/workspace')).json();
    const workspace = await getWorkspace();
    const send = (path, body = {}, source = origin) => fetch(origin + '/api/' + path, {
      method: 'POST', headers: { Origin: source, 'Content-Type': 'application/json', 'X-Policy-Session': workspace.requestKey },
      body: JSON.stringify({ revision: workspace.state.revision, frameId: 'target', ...body }),
    });
    await run({ send, origin, workspace, getWorkspace, state });
  } finally {
    const closed = once(child, 'exit');
    child.kill();
    await closed;
    await rm(state, { recursive: true, force: true });
  }
}

test('only a same-origin workspace request can signal a replaceable session', { timeout: 10000 }, async () => {
  await withServer(async ({ origin, send }) => {
    const confirm = (source) => fetch(origin + '/api/screen-change-preview', {
      method: 'POST', headers: { Origin: source, 'Content-Type': 'application/json', 'X-Policy-Session': 'expired' },
      body: JSON.stringify({ frameId: 'target', operation: '/api/delete-screen' }),
    });
    const expired = await confirm(origin);
    assert.equal(expired.status, 403);
    assert.equal((await expired.json()).code, 'workspace_session_changed');
    const wrongOrigin = await confirm('https://example.test');
    assert.equal(wrongOrigin.status, 403);
    assert.equal((await wrongOrigin.json()).code, undefined);
    const preview = async () => (await (await send('screen-change-preview', { operation: '/api/delete-screen' })).json());
    const initial = await preview();
    assert.match(initial.fingerprint, /^[a-f0-9]{64}$/);
    assert.equal((await preview()).fingerprint, initial.fingerprint);
  });
});

test('화면 삭제는 검토한 정책과 소스 경로를 개발 요청에 보존한다', { timeout: 10000 }, async () => {
  await withServer(async ({ send, origin, getWorkspace }) => {
    const frameId = 'reference';
    const inbox = () => fetch(origin + '/api/development-requests').then(response => response.json());
    const outbox = () => fetch(origin + '/api/development-outbox').then(response => response.json());
    assert.equal((await send('delete-screen', { frameId })).status, 409);
    const { version, change } = await (await send('screen-change-preview', { frameId, operation: '/api/delete-screen' })).json();
    assert.equal(change.action, 'delete');
    assert.equal(change.findings[0].kind, 'conflict');
    assert.equal(change.findings[0].sourcePath, 'policies/chat-scroll.feature');
    assert.match(change.scope[0], /화면과 진입 경로를 제거/);
    assert.equal((await getWorkspace()).state.deletedScreens, undefined);
    assert.equal((await outbox()).requests.length, 0);
    assert.equal((await send('delete-screen', { frameId: 'target', reviewVersion: version })).status, 409);
    const removed = await send('delete-screen', { frameId, reviewVersion: version });
    assert.equal(removed.status, 200);
    const { request } = await removed.json();
    const [entry] = (await outbox()).requests;
    assert.equal(entry.id, request.id);
    assert.equal(entry.status, 'draft');
    assert.deepEqual(entry.change.findings, change.findings);
    assert.equal((await inbox()).requests.length, 0);
    assert.equal((await send('screen-change-request-send', { requestId: entry.id, version })).status, 409);
    assert.equal((await send('screen-change-request-send', { requestId: entry.id, version: entry.version })).status, 200);
    assert.equal((await inbox()).requests[0].id, entry.id);
    const detail = await fetch(origin + '/api/development-requests?id=' + entry.id);
    assert.equal(detail.status, 200);
    assert.deepEqual((await detail.json()).brief.change.findings, change.findings);
    const revision = (await getWorkspace()).state.revision;
    assert.equal((await confirmScreenChange(send, 'restore-screen', { frameId, revision })).status, 200);
    assert.equal((await inbox()).requests.length, 0, '복구 후 이미 전송한 삭제 지시서를 다시 열 수 없다');
  });
});

test('새 화면 정책에서 동일한 조건의 결과가 달라지면 충돌 후보를 기록한다', () => {
  const base = 'Feature: Access\n  Scenario: Role check\n    Given a user is signed in\n    When the user opens the policy\n';
  const policy = { id: 'read', title: 'Read access', digest: 'a'.repeat(64), state: '등록 정책',
    source: '```gherkin\n' + base + '    Then the user reads the policy\n```\n', linked: false };
  const review = reviewScreenChange('add', 'New screen', 'Create a screen', [policy],
    { title: 'New policy', source: base + '    Then access is denied\n' });
  assert.equal(review.findings[0].kind, 'conflict');
  assert.equal(review.findings[0].scenario, 'Role check');
  const sameOutcome = reviewScreenChange('add', 'New screen', 'Create a screen', [policy],
    { title: 'New policy', source: base + '    Then the user reads the policy\n' });
  assert.equal(sameOutcome.findings[0].kind, 'review');
});

test('handoff requires opening and reviewing the exact approved offline prototype', { timeout: 10000 }, async () => {
  await withServer(async ({ send, origin, workspace }) => {
    let revision = workspace.state.revision;
    const post = (route, value = {}) => send(route, { revision, frameId: 'layout', ...value });
    assert.equal(workspace.handoffEnabled, true);
    assert.equal((await post('handoff-review-start')).status, 409);
    assert.equal((await post('handoff-submit')).status, 409);
    const input = {
      title: '오프라인 검수', scenario: '합성 메시지 확인',
      given: '새 대화를 열었다', when: '합성 메시지를 보낸다', then: '대화에 메시지가 표시된다',
    };
    let state = await (await post('draft', { input })).json();
    revision = state.revision;
    const digest = state.screens.layout.draft.digest;
    const { inspection } = await (await post('inspect-draft', { digest })).json();
    state = await (await post('approve', { digest, inspection })).json();
    revision = state.revision;
    assert.equal((await post('handoff-preview', { digest })).status, 409);
    const { frame, token } = await (await post('handoff-review-start', { digest })).json();
    assert.equal((await post('handoff-review-finish', { digest, token, observed: '메시지 표시를 확인했다.' })).status, 409);
    const opened = await fetch(origin + frame);
    assert.equal(opened.status, 200);
    assert.match(opened.headers.get('content-security-policy'), /default-src 'none'/);
    const html = await opened.text();
    assert.match(html, /<meta http-equiv="Content-Security-Policy"/);
    assert.ok(!html.includes(token));
    state = await (await post('handoff-review-finish', { digest, token, observed: '메시지 표시를 확인했다.' })).json();
    revision = state.revision;
    assert.match(state.screens.layout.handoffReview.version, /^[0-9a-f]{64}$/);
    state = await (await post('draft', { input: { ...input, then: '대화에 질문과 답변이 표시된다' } })).json();
    revision = state.revision;
    assert.equal((await post('handoff-preview', { digest })).status, 409);
    assert.equal((await fetch(origin + frame)).status, 409);
  }, { editable: true, handoff: true });
});

test('HTTP에서 승인 전에 프레임 생성과 검수, 개발 요청 내려받기를 차단한다', { timeout: 10000 }, async () => {
  await withServer(async ({ send, origin }) => {
    for (const action of ['approve', 'run', 'review', 'export-request']) {
      assert.equal((await send(action)).status, 409, action);
    }
    const frame = await fetch(origin + '/frame');
    assert.equal(frame.status, 200);
    assert.equal(frame.headers.get('content-security-policy'),
      "sandbox allow-scripts allow-forms; frame-ancestors 'self'; form-action 'none'");
    assert.match(await frame.text(), /\['localStorage', 'sessionStorage'\]/);
    assert.equal((await fetch(origin + '/frame?run=expired')).status, 409);
    const page = await fetch(origin + '/');
    assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.equal((await send('issue')).status, 404);
    assert.equal((await send('review-pilot?screen=target')).status, 404);
    assert.equal((await fetch(origin + '/api/review-pilot?screen=__proto__')).status, 400);
    assert.equal((await fetch(origin + '/api/review-pilot?screen=missing')).status, 404);
    assert.equal((await send('review', { frameId: '__proto__' })).status, 409);
    assert.equal((await send('review', {}, 'https://example.test')).status, 403);
    const spoofed = await new Promise((resolve, reject) => get(origin + '/api/workspace', {
      headers: { Host: 'example.test' },
    }, response => {
      response.resume();
      resolve(response.statusCode);
    }).on('error', reject));
    assert.equal(spoofed, 421);
  });
});

test('기존 원문을 재사용하고 확인한 초안만 승인하며, 수정 중 기존 승인본을 보존한다', { timeout: 10000 }, async () => {
  await withServer(async ({ send, origin, workspace, getWorkspace, state }) => {
    const policy = workspace.policies[0];
    const input = { title: '채팅 최신 응답', scenario: '이전 메시지를 읽는 중 새 응답이 도착한다',
      given: '사용자가 이전 메시지를 읽고 있다', when: '같은 대화에 응답이 도착한다',
      then: '입력창 위에 최신 응답 보기를 표시한다' };
    const valid = async (action, body) => {
      const response = await send(action, body);
      assert.equal(response.status, 200, action);
      return response.json();
    };
    const readPilot = async (id = 'target') => {
      const response = await fetch(origin + '/api/review-pilot?screen=' + id);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      return response.json();
    };
    const emptyPilot = { frame: { id: 'target', title: '모바일 AI FDE' }, review: null };
    assert.deepEqual(await readPilot(), emptyPilot);
    assert.equal((await send('link-policy', { policyId: policy.id, digest: 'bad' })).status, 409);
    let snapshot = await valid('link-policy', { policyId: policy.id, digest: policy.digest });
    assert.equal(snapshot.screens.target.links[0].markdown, policy.markdown);
    assert.equal(snapshot.screens.reference, undefined);
    assert.equal((await valid('link-policy', { revision: snapshot.revision, policyId: policy.id, digest: policy.digest })).revision, snapshot.revision);
    assert.equal((await send('dialogue', { revision: snapshot.revision, references: ['target'], intent: 'chat', text: '검수' })).status, 422);
    snapshot = await valid('draft', { revision: snapshot.revision, input });
    const draft = snapshot.screens.target.draft;
    assert.deepEqual(await readPilot(), emptyPilot);
    const revision = snapshot.revision;
    const digest = draft.digest;
    const { document } = await valid('policy-document', { source: draft.source });
    assert.equal(document.sections[0].title, input.scenario);
    assert.equal(document.sections[0].steps[2].text, input.then);
    assert.equal((await getWorkspace()).state.revision, revision);
    assert.equal((await send('approve', { revision, digest })).status, 409);
    const inspection = await valid('inspect-draft', { revision, digest });
    assert.equal(inspection.source, draft.source);
    snapshot = await valid('draft', { revision, input: { ...input, then: '대화 제목 아래에 최신 응답 보기를 표시한다' } });
    const replacement = snapshot.screens.target.draft.digest;
    assert.equal((await send('approve', { revision: snapshot.revision, digest: replacement, inspection: inspection.inspection })).status, 409);
    const reviewed = await valid('inspect-draft', { revision: snapshot.revision, digest: replacement });
    snapshot = await valid('approve', { revision: snapshot.revision, digest: replacement, inspection: reviewed.inspection });
    const approvedPilot = { frame: emptyPilot.frame, review: { title: input.title,
      source: reviewed.source, digest: replacement, status: 'approved' } };
    assert.deepEqual(await readPilot(), approvedPilot);
    assert.deepEqual(await readPilot('reference'), { frame: { id: 'reference', title: '일반 챗봇' }, review: null });
    assert.equal((await send('export-request', { revision: snapshot.revision, digest: 'stale' })).status, 409);
    assert.equal((await send('export-request', { revision: snapshot.revision - 1, digest: replacement })).status, 409);
    assert.equal((await send('export-request', { revision: snapshot.revision, digest: replacement }, 'https://example.test')).status, 403);
    const bundle = await valid('export-request', { revision: snapshot.revision, digest: replacement });
    assert.deepEqual(bundle, {
      formatVersion: 1,
      project: { id: 'unad-agent', name: 'U NAD Agent' },
      screen: { id: 'target', title: '모바일 AI FDE', surface: 'AI FDE' },
      build: { commit: 'a'.repeat(40), artifact: draft.manifest.artifact },
      title: input.title,
      gherkin: reviewed.source,
      digest: replacement,
      sourceSha256: hash(reviewed.source),
      approvedAt: snapshot.screens.target.approved.at,
      prototype: { interaction: 'document-review',
        linkedPolicies: [{ id: 'chat-scroll', title: '채팅 읽기 위치', scenarios: [] }] },
    });
    snapshot = await valid('draft', { revision: snapshot.revision, input });
    assert.equal(snapshot.screens.target.active.draft.digest, replacement);
    assert.equal(snapshot.screens.target.approved, null);
    assert.equal((await send('export-request', { revision: snapshot.revision, digest: replacement })).status, 409);
    assert.deepEqual(await readPilot(), approvedPilot);
    assert.deepEqual((await getWorkspace()).state, JSON.parse(await readFile(join(state, 'workspace.json'), 'utf8')));
  });
});


test('동일 리비전으로 초안을 동시에 저장하면 한 요청만 기록한다', { timeout: 10000 }, async () => {
  await withServer(async ({ send, getWorkspace, state }) => {
    const input = { title: '채팅 최신 응답', scenario: '이전 메시지를 읽는 중 새 응답이 도착한다',
      given: '사용자가 이전 메시지를 읽고 있다', when: '같은 대화에 응답이 도착한다',
      then: '입력창 위에 최신 응답 보기를 표시한다' };
    const responses = await Promise.all([
      send('draft', { input }),
      send('draft', { input: { ...input, then: '대화 제목 아래에 최신 응답 보기를 표시한다' } }),
    ]);
    assert.deepEqual(responses.map(response => response.status).sort(), [200, 409]);
    const [accepted, rejected] = await Promise.all([
      responses.find(response => response.ok).json(),
      responses.find(response => !response.ok).json(),
    ]);
    assert.deepEqual(rejected, { error: '새로운 정책 변경이 있습니다. 페이지를 새로 열어 주세요.' });
    assert.equal(accepted.revision, 1);
    assert.deepEqual((await getWorkspace()).state, accepted);
    assert.deepEqual(JSON.parse(await readFile(join(state, 'workspace.json'), 'utf8')), accepted);
  });
});

test('선택한 입력창만 토큰으로 편집하고 시안과 승인 정책을 구분해 저장한다', { timeout: 15000 }, async () => {
  await withServer(async ({ send, getWorkspace, origin, workspace }) => {
    const { artifact, designRevision } = workspace.frameEditor;
    assert.equal(workspace.frameEditor.frameId, 'layout');
    const frame = await fetch(origin + '/frame?edit=layout');
    assert.equal(frame.status, 200);
    assert.match(await frame.text(), /policy-canvas:edit-selected/);
    assert.equal((await fetch(origin + '/frame?edit=reference')).status, 404);
    const designUrl = origin + '/frame?edit=layout&view=design';
    assert.equal((await fetch(designUrl)).status, 404);

    const request = { intent: 'design', dialogueId: 'd'.repeat(32), frameId: 'layout', artifact, designRevision,
      component: 'unad_chat_composer', model: 'fixture-model', text: '입력창 아래 여백을 8px로 줄인다.' };
    const screenSelection = { anchor: { stableId: 'composer', cssPath: 'form#composer' },
      section: { kind: 'section', identifier: '#chat' }, artifact };
    assert.equal((await send('dialogue', { ...request, frameId: 'target' })).status, 404);
    assert.equal((await send('dialogue', { ...request, component: 'other' })).status, 409);
    assert.equal((await send('dialogue', { ...request, artifact: 'stale' })).status, 409);
    assert.equal((await send('dialogue', { ...request, designRevision: 'stale' })).status, 409);
    assert.equal((await send('dialogue', { ...request, screenSelection: { ...screenSelection, artifact: 'stale' } })).status, 409);
    assert.equal((await send('dialogue', { ...request, screenSelection: { ...screenSelection,
      anchor: { stableId: 'header', cssPath: 'header#header' } } })).status, 409);
    assert.equal((await send('dialogue', { ...request, text: '허용되지 않은 CSS' })).status, 422);
    assert.deepEqual((await getWorkspace()).state, workspace.state);

    let response = await send('dialogue', { ...request, screenSelection });
    assert.equal(response.status, 200);
    let snapshot = await response.json();
    assert.equal(snapshot.screens.layout.screenEdit.preview, '--space-2');
    assert.deepEqual(snapshot.screens.layout.history, []);
    const editTimes = snapshot.screens.layout.screenEdit.history.map(({ createdAt }) => Date.parse(createdAt));
    assert.equal(editTimes.length, 2);
    assert.ok(editTimes.every(Number.isFinite) && editTimes[0] <= editTimes[1]);
    const designPreview = await fetch(designUrl);
    assert.equal(designPreview.status, 200);
    assert.match(await designPreview.text(), /"viewSpacing":"--space-2"/);

    const change = async action => {
      const response = await confirmScreenChange(send, 'screen-edit', {
        frameId: 'layout', artifact, designRevision, revision: snapshot.revision, action,
        ...(action === 'apply' && { instruction: '여백만 변경하고 입력 동작을 유지합니다.' }),
      });
      assert.equal(response.status, 200);
      snapshot = await response.json();
    };
    await change('apply');
    assert.equal(snapshot.screens.layout.screenEdit.applied, '--space-2');
    assert.equal(snapshot.screens.layout.screenEdit.preview, undefined);
    assert.equal((await fetch(designUrl)).status, 200);
    const outbox = async () => (await (await fetch(origin + '/api/development-outbox')).json()).requests;
    const [appliedRequest] = await outbox();
    assert.equal(appliedRequest.change.instruction, '여백만 변경하고 입력 동작을 유지합니다.');
    assert.deepEqual(appliedRequest.change.elementEdit, {
      operation: 'apply', component: 'unad_chat_composer', label: '메시지 입력창', selector: '#composer',
      property: 'margin-block-end', before: null, after: '--space-2',
    });
    await change('reset');
    const requests = await outbox();
    assert.equal(requests.length, 1);
    assert.notEqual(requests[0].id, appliedRequest.id);
    assert.equal(requests[0].status, 'draft');
    assert.equal((await fetch(designUrl)).status, 404);
    assert.equal((await getWorkspace()).state.screens.layout.screenEdit.applied, undefined);
    assert.equal(snapshot.screens.layout.approved, undefined);
    assert((await getWorkspace()).policies.some(item => item.id === 'chat-scroll' && item.markdown === '읽던 위치를 유지한다.'));
  }, { editable: true, configure: configureCodexFixture });
});

test('선택 영역과 디자인 규칙이 일치할 때만 시안을 저장하고 기존 입력창 시안을 보존한다', { timeout: 15000 }, async () => {
  await withServer(async ({ send, workspace, origin }) => {
    const composer = workspace.frameEditor;
    const header = workspace.frameEditors.find(editor => editor.component === headerRule.component);
    assert.equal(header.property, 'padding-inline');
    const select = (editor, anchor) => ({ artifact: editor.artifact, anchor, section: { kind: 'section' } });
    const headerSelection = select(header, {
      cssPath: 'html > body > header.app-bar', tagName: 'header',
    });
    const composerSelection = select(composer, { cssPath: 'form#composer', stableId: 'composer' });
    const edit = (editor, revision, screenSelection, text = '선택 영역의 지정된 여백을 8px로 변경한다.') =>
      send('dialogue', { revision, intent: 'design', dialogueId: 'a'.repeat(32), frameId: editor.frameId,
        artifact: editor.artifact, designRevision: editor.designRevision, component: editor.component,
        model: 'fixture-model', screenSelection, text });
    assert.equal((await edit(header, 0, composerSelection)).status, 409);
    assert.equal((await edit(header, 0)).status, 409);
    assert.equal((await edit(header, 0, headerSelection, '허용되지 않은 CSS')).status, 422);

    const old = await edit(composer, 0, composerSelection);
    assert.equal(old.status, 200);
    const original = await old.json();
    const updated = await edit(header, original.revision, headerSelection);
    assert.equal(updated.status, 200);
    const result = (await updated.json()).screens.layout;
    assert.equal(result.screenEdit.designRevision, header.designRevision);
    assert.equal(result.screenEdit.preview, '--space-2');
    assert.deepEqual(result.screenEditArchive, [original.screens.layout.screenEdit]);
    assert.equal(result.approved, undefined);

    const show = editor => fetch(origin + '/frame?edit=layout&view=design&design=' + editor.designRevision);
    const headerPreview = await show(header);
    assert.equal(headerPreview.status, 200);
    assert.match(await headerPreview.text(), /"selector":"header\.app-bar","label":"대화 헤더","property":"padding-inline"/);
    assert.equal((await show(composer)).status, 200);
  }, { editable: true, configure: configureCodexFixture });
});

test('화면 수정에서 정책이 필요한 답변에 원래 화면, 요청과 선택 영역을 저장한다', { timeout: 15000 }, async () => {
  await withServer(async ({ send, workspace, getWorkspace }) => {
    const { artifact, component, designRevision, frameId } = workspace.frameEditor;
    const screenSelection = { artifact, label: '메시지 입력창', anchor: { stableId: 'composer', cssPath: 'form#composer',
      textQuote: { exact: '메시지를 입력하세요' } }, section: { kind: 'section', identifier: 'composer' } };
    const dialogue = (text, revision = 0) => send('dialogue', { intent: 'design', dialogueId: 'a'.repeat(32),
      model: 'fixture-model', frameId, artifact, component, designRevision, screenSelection, text, revision });
    const text = '여기서 미리보기가 제공되어야 합니다.';
    const changed = await dialogue(text);
    assert.equal(changed.status, 200);
    const updated = await changed.json();
    const { screenEdit, draft } = updated.screens[frameId];
    assert.equal(draft, undefined);
    assert.equal(screenEdit.preview, undefined);
    const request = screenEdit.history.at(-1).policyRequest;
    assert.equal(request.frameId, frameId);
    assert.equal(request.text, text);
    assert.equal(request.area.label, screenSelection.label);
    assert.equal(request.area.artifact, artifact);
    assert.equal(request.area.anchor.cssPath, screenSelection.anchor.cssPath);
    assert.equal(request.area.anchor.textQuote, '메시지를 입력하세요');
    assert.deepEqual((await getWorkspace()).state.screens[frameId].screenEdit.history.at(-1).policyRequest, request);

    const reply = await dialogue('뜻을 확인해 주세요.', updated.revision);
    assert.equal(reply.status, 200);
    const { screenEdit: clarified } = (await reply.json()).screens[frameId];
    assert.equal(clarified.history.at(-1).policyRequest, undefined);
    assert.equal(clarified.preview, undefined);
  }, { editable: true, configure: configureCodexFixture });
});

test('프로젝트 디자인 시스템별 토큰을 강제하고 디자인 버전이 바뀌면 이전 시안을 격리한다', { timeout: 15000 }, async () => {
  await withServer(async ({ origin }) => {
    const model = 'fixture-model';
    const get = async prefix => (await fetch(origin + prefix + '/api/workspace')).json();
    const designRequest = async (prefix, snapshot, text) => fetch(origin + prefix + '/api/dialogue', {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Policy-Session': snapshot.requestKey },
      body: JSON.stringify({ revision: snapshot.state.revision, intent: 'design', dialogueId: 'e'.repeat(32),
        frameId: 'layout', component: editRule.component, artifact: snapshot.frameEditor.artifact,
        designRevision: snapshot.frameEditor.designRevision, model, text }),
    });
    const switchDesign = async id => {
      const url = origin + '/api/projects/unad-agent/settings';
      const { requestKey, revision } = await (await fetch(url)).json();
      const response = await fetch(url, { method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Policy-Session': requestKey },
        body: JSON.stringify({ field: 'design', value: id, revision }) });
      assert.equal(response.status, 200);
    };
    const alpha = await get('');
    const beta = await get('/p/policy-canvas');
    assert.equal(alpha.frameEditor.design.id, 'alpha-design');
    assert.equal(beta.frameEditor.design.id, 'beta-design');
    assert.equal((await designRequest('/p/policy-canvas', beta, '8px 토큰')).status, 422);
    assert.equal((await designRequest('/p/policy-canvas', beta, '대체 토큰')).status, 200);
    assert.equal((await designRequest('', alpha, '8px 토큰')).status, 200);
    const savedAlpha = await get('');
    await switchDesign('alpha-alternate');
    const updated = await get('');
    assert.notEqual(updated.frameEditor.designRevision, alpha.frameEditor.designRevision);
    assert.equal((await designRequest('', { ...updated, frameEditor: alpha.frameEditor }, '8px 토큰')).status, 409);
    assert.equal((await fetch(origin + '/frame?edit=layout&view=design')).status, 404);
    assert.equal((await designRequest('', updated, '대체 토큰')).status, 200);
    const changed = await get('');
    assert.equal(changed.state.screens.layout.screenEdit.preview, '--other-gap');
    assert.deepEqual(changed.state.screens.layout.screenEditArchive, [savedAlpha.state.screens.layout.screenEdit]);
    assert.equal((await get('/p/policy-canvas')).state.screens.layout.screenEdit.preview, '--other-gap');
    await switchDesign('alpha-design');
    const restored = await fetch(origin + '/frame?edit=layout&view=design');
    assert.match(await restored.text(), /"viewSpacing":"--space-2"/);
  }, { multiple: true, editable: true, configure: async (state, env) => {
    await configureCodexFixture(state, env);
    const alternative = { ...editRule, spacing: { '--other-gap': 12, '--space-5': 20 } };
    await Promise.all([
      writeFile(join(state, 'alpha.json'), JSON.stringify(editRule)),
      writeFile(join(state, 'alternate.json'), JSON.stringify(alternative)),
      writeFile(join(state, 'sources.json'), JSON.stringify({ designSystems: [
        { id: 'alpha-design', label: 'Alpha', source: 'fixture', version: '1', file: 'alpha.json', projectId: 'unad-agent', defaultFor: 'unad-agent' },
        { id: 'alpha-alternate', label: 'Alpha', source: 'fixture', version: '2', file: 'alternate.json', projectId: 'unad-agent' },
        { id: 'beta-design', label: 'Beta', source: 'fixture', version: '1', file: 'alternate.json', projectId: 'policy-canvas', defaultFor: 'policy-canvas' },
      ] })),
    ]);
    env.POLICY_CANVAS_SOURCES = join(state, 'sources.json');
  } });
});

test('진행 중인 대화만 중지하고, 전송을 완료한 첨부는 대화에서 다시 미리 본다', { timeout: 15000 }, async () => {
  await withServer(async ({ send, getWorkspace, state, workspace }) => {
    const dialogueId = 'a'.repeat(32);
    const image = { name: '검수.png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/TsAAAAASUVORK5CYII=' };
    const text = '문서 미리보기 검수';
    const document = { name: '정책.txt', data: Buffer.from(text).toString('base64') };
    const expectedDocument = { kind: 'document', name: document.name, text, truncated: false };
    assert.deepEqual(await (await send('attachment-preview', { attachment: document })).json(), expectedDocument);
    assert.deepEqual((await getWorkspace()).state, workspace.state);
    const request = { dialogueId, intent: 'chat', text: '검수 질문', model: 'fixture-model', attachments: [image, document] };
    const pending = send('dialogue', request);
    const started = join(state, 'codex-started');
    for (let retry = 0; retry < 80; retry++) {
      if (await readFile(started, 'utf8').catch(() => '')) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.equal(await readFile(started, 'utf8'), 'started');
    const cancel = async body => (await send('dialogue/cancel', body)).json();
    assert.deepEqual(await cancel({ dialogueId: 'b'.repeat(32) }), { cancelled: false });
    assert.deepEqual(await cancel({ dialogueId, frameId: 'reference' }), { cancelled: false });
    assert.equal((await send('dialogue/cancel', { dialogueId }, 'https://example.test')).status, 403);
    assert.deepEqual(await cancel({ dialogueId }), { cancelled: true });
    assert.deepEqual(await (await pending).json(), { cancelled: true });
    assert.deepEqual((await getWorkspace()).state, workspace.state);
    await assert.rejects(access(join(state, 'attachment-previews')), { code: 'ENOENT' });
    assert.deepEqual(await cancel({ dialogueId }), { cancelled: false });

    const response = await send('dialogue', { ...request, dialogueId: 'c'.repeat(32) });
    assert.equal(response.status, 200);
    const completed = await response.json();
    assert.deepEqual(completed.screens.target.history.map(({ role, text }) => [role, text]),
      [['user', '검수 질문'], ['assistant', '검수 응답']]);
    const history = completed.screens.target.history;
    const times = history.map(({ createdAt }) => Date.parse(createdAt));
    assert.ok(times.every(Number.isFinite) && times[0] <= times[1]);
    const persistedHistory = (await getWorkspace()).state.screens.target.history;
    assert.deepEqual(persistedHistory.map(({ createdAt }) => createdAt), history.map(({ createdAt }) => createdAt));
    const persisted = persistedHistory[0].attachments;
    assert.deepEqual(persisted.map(({ name, kind }) => [name, kind]), [[image.name, 'image'], [document.name, 'document']]);
    assert.equal((await send('attachment-preview', { previewId: persisted[0].previewId, frameId: 'reference' })).status, 404);
    assert.equal((await send('attachment-preview', { previewId: persisted[0].previewId }, 'https://example.test')).status, 403);
    assert.deepEqual(await (await send('attachment-preview', { previewId: persisted[0].previewId })).json(),
      { kind: 'image', mediaType: 'image/png', data: image.data });
    assert.deepEqual(await (await send('attachment-preview', { previewId: persisted[1].previewId })).json(), expectedDocument);
  }, { configure: configureCodexFixture });
});

async function configureCodexFixture(state, env, screen) {
  await writeFile(join(state, 'codex'), `#!${process.execPath}
const { existsSync, writeFileSync } = require('node:fs');
const { createInterface } = require('node:readline');
const started = ${JSON.stringify(join(state, 'codex-started'))};
const lastTurn = ${JSON.stringify(join(state, 'codex-last-turn.json'))};
if (process.argv[2] === '--version') {
  console.log('codex-cli 9999.0.0');
} else {
  const write = response => console.log(JSON.stringify(response));
  const results = {
    initialize: {}, 'account/read': { account: { type: 'chatgpt' } },
    'model/list': { data: [
      { model: 'fixture-model', defaultReasoningEffort: 'low',
        supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'high' }] },
      { model: 'fixture-basic' },
    ] }, 'config/read': { config: {} },
    'thread/start': { thread: { id: 'fixture-thread' }, activePermissionProfile: { id: 'policy-canvas' } },
    'mcpServerStatus/list': { data: [] }, 'turn/start': {},
  };
  let baseInstructions;
  let own;
  const rpc = (headers, method, rpcParams, verb = 'POST') => fetch(own.url, { method: verb, headers: { ...headers,
    'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
  body: verb === 'POST' ? JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: rpcParams }) : undefined });
  const call = async (name, args) => JSON.parse((await (await rpc(own.http_headers, 'tools/call', { name, arguments: args })).json()).result.content[0].text);
  createInterface({ input: process.stdin }).on('line', async line => {
    const { id, method, params } = JSON.parse(line);
    if (id === undefined) return;
    if (method === 'thread/start') {
      baseInstructions = params.baseInstructions;
      own = Object.values(params.config.mcp_servers).find(server => server.url);
      own && (own.name = Object.keys(params.config.mcp_servers).find(name => params.config.mcp_servers[name] === own));
    }
    if (method === 'mcpServerStatus/list' && own) {
      const { tools } = (await (await rpc(own.http_headers, 'tools/list', {})).json()).result;
      write({ id, result: { data: [{ name: own.name, tools: Object.fromEntries(tools.map(tool => [tool.name, tool])) }] } });
      return;
    }
    write({ id, result: results[method] });
    if (method !== 'turn/start') return;
    const prompt = params.input[0].text;
    writeFileSync(lastTurn, JSON.stringify({ baseInstructions, prompt, effort: params.effort }));
    if (params.outputSchema.properties.evidenceIds) {
      const record = { toolNames: [], unauthorized: (await rpc({}, 'tools/list', {})).status,
        get: (await rpc(own.http_headers, '', {}, 'GET')).status };
      const cards = (await call('policy_context_list', {}));
      record.cards = cards.map(({ kind, label, selectedBase }) => ({ kind, label, selectedBase }));
      const unreadBase = prompt.slice(prompt.lastIndexOf('"role":"user"')).includes('읽지 않고');
      const read = unreadBase ? cards.filter(card => card.kind === 'code') : cards.slice(0, 5);
      const ids = [];
      if (read.length) {
        write({ method: 'item/started', params: { threadId: 'fixture-thread', item: { type: 'mcpToolCall', server: own.name, tool: 'policy_context_read' } } });
        const results = await call('policy_context_read', { ids: [...read.map(card => card.id), '0'.repeat(18)] });
        for (const result of results) {
          if (result.error) { record.unlisted = true; continue; }
          const card = read.find(item => item.id === result.id);
          ids.push(card.id);
          record[card.kind] = result.text;
        }
      }
      writeFileSync(lastTurn + '.context', JSON.stringify(record));
      const chatProposal = params.outputSchema.properties.proposal.anyOf[0].required.includes('sampleMessage');
      const proposal = prompt.includes('"intent":"propose"')
        ? { title: '읽기 위치 수정', scenario: '읽던 위치를 유지한다', ...(chatProposal
          ? { ...${JSON.stringify(contract)}, sampleMessage: '검수 질문' }
          : { given: '대화가 열려 있다', when: '새 답변이 도착한다', then: '읽던 위치를 유지한다' }) } : null;
      write({ method: 'turn/completed', params: { threadId: 'fixture-thread', turn: { status: 'completed', items: [{ type: 'agentMessage',
        text: JSON.stringify({ reply: '근거를 확인했습니다.', followUp: unreadBase ? '수정안을 다시 이어갈까요?' : null,
          readyToDraft: false, recommendedPolicyId: unreadBase ? 'chat-scroll' : null,
          proposal, evidenceIds: [...ids, 'f'.repeat(18)] }) }] } } });
      // After the dialogue ends the same bearer must no longer open the context.
      setTimeout(async () => writeFileSync(lastTurn + '.after', String((await rpc(own.http_headers, 'tools/list', {})).status)), 120);
      return;
    }
    const design = params.outputSchema.properties.spacing;
    const properties = params.outputSchema.properties;
    if (properties.openQuestions) {
      const decided = prompt.includes('결정완료');
      const authored = prompt.includes('"intent":"propose"') && decided;
      write({ method: 'turn/completed', params: { threadId: 'fixture-thread', turn: { status: 'completed', items: [{ type: 'agentMessage',
        text: JSON.stringify({ reply: authored ? '초안을 작성했습니다.' : decided ? '초안 만들기 버튼으로 진행해 주세요.' : '어느 동작에 적용하나요?',
          followUp: null, readyToDraft: decided, recommendedPolicyId: null, openQuestions: authored ? ['예외 문구는 무엇인가요?'] : [],
          proposal: authored ? { title: prompt.includes('결정완료 수정') ? '합성 수정 초안' : '합성 초안',
            scenario: '합성 시나리오를 확인한다', given: '화면이 열려 있다',
            when: '사용자가 전송한다', then: '결과가 표시된다' } : null }) }] } } });
      return;
    }
    if (properties.story && properties.journey) {
      const promptText = params.input.find(item => item.type === 'text').text;
      const context = JSON.parse(promptText.split('\\n').at(-1));
      const question = context.dialogue.findLast(item => item.role === 'user')?.text.includes('목표가 정해지지 않았습니다')
        ? '참가 신청을 마친 사용자가 어떤 결과를 확인해야 하나요?' : null;
      const story = { actor: '워크숍에 참여하려는 사람', goal: '워크숍 참가 신청을 마친다',
        value: '신청자가 자기 신청이 접수됐는지 확인한다' };
      write({ method: 'turn/completed', params: { threadId: 'fixture-thread', turn: { status: 'completed',
        items: [{ type: 'agentMessage', text: JSON.stringify({ reply: '스토리를 정리했습니다.', question,
          story: question ? null : story,
          journey: question ? [] : ['참여할 워크숍을 결정한다', '참가 의사를 전달한다', '신청이 접수됐음을 확인한다'] }) }] } } });
      return;
    }
    if (properties.scenarios || properties.form) {
      const form = { title: '워크숍 참가 신청', summary: '이름을 입력해 신청합니다.', label: '이름', placeholder: '합성 이름 입력',
        submit: '신청', error: '이름을 입력해 주세요.', success: '신청이 완료되었습니다.' };
      const policy = { title: '워크숍 참가 신청', scenarios: [
        { name: '이름을 비우고 신청한다', given: '신청 화면이 초기 상태다', when: '이름 없이 신청을 누른다', then: '이름 필수 오류를 표시한다' },
        { name: '유효한 이름으로 신청한다', given: '신청 화면이 초기 상태다', when: '테스트참가자01로 신청을 누른다', then: '신청 완료를 표시한다' }] };
      const body = properties.scenarios ? { ...policy, ...(properties.question && { question: null }) } : { form };
      write({ method: 'turn/completed', params: { threadId: 'fixture-thread', turn: { status: 'completed',
        items: [{ type: 'agentMessage', text: JSON.stringify({ reply: '준비했습니다.', ...body }) }] } } });
      return;
    }
    if (!design && !properties.styles && !properties.screen && !existsSync(started)) {
      writeFileSync(started, 'started');
      return;
    }
    const screen = ${JSON.stringify(screen ?? null)};
    if (screen && params.input[0].text.includes('등록되지 않은 토큰')) screen.sections[0].spacing = '--missing-token';
    const request = properties.styles ? JSON.parse(prompt.split('\\n').at(-1)).request : '';
    const responseFields = { styles: [], text: null, target: null, childOrder: null, interaction: null };
    const answer = properties.styles ? (
      request.startsWith('시트가 여러개') ? { ...responseFields, reply: '워크시트와 연결 열을 파일별로 선택합니다.', outcome: 'answer' } :
      request === '변경이 섞인 답변' ? { ...responseFields, reply: '설명', outcome: 'answer', target: '0:' } :
      request === '형식이 빠진 답변' ? { styles: [], text: null, reply: '설명', outcome: 'answer' } :
      request === '빈 화면 수정' ? { ...responseFields, reply: '시안', outcome: 'design' } :
      request === '간격과 처리 조건 변경' ? { ...responseFields, reply: '간격을 넓혔습니다.', outcome: 'design-and-policy',
        styles: [{ property: 'gap', value: '12px' }] } :
      request === '선택기를 조금 더 넓혀 주세요' ? { ...responseFields, reply: '선택기 너비를 넓혔습니다.', outcome: 'design',
        styles: [{ property: 'width', value: '190px' }] } :
      prompt.includes('허용되지 않은 CSS') ? { reply: '시안', outcome: 'design',
        styles: [{ property: 'background', value: 'url(https://example.test/image.png)' }], text: null } :
      prompt.includes('"request":"문구 변경') ? { reply: '시안', outcome: 'design', styles: [], text: '계속하기' } :
      { reply: '시안', outcome: 'design', styles: [{ property: 'min-height',
        value: prompt.includes('"request":"정의되지 않은 토큰') ? 'var(--missing-height)' : 'var(--control-lg)' },
        { property: 'padding-inline', value: '20px' }], text: null }
    ) : design ? (prompt.includes('"request":"여기서 미리보기가') ?
      { reply: '미리보기 정책을 검토해 주세요.', outcome: 'policy', spacing: null } :
      prompt.includes('"request":"뜻을 확인해') ? { reply: '어떤 영역을 말씀하시나요?', outcome: 'clarify', spacing: null } :
      { reply: '아래 여백을 8px로 표시합니다.', outcome: 'design',
        spacing: prompt.includes('허용되지 않은 CSS') ? '0px;display:none' :
          prompt.includes('대체 토큰') ? '--other-gap' : '--space-2' }) :
      params.outputSchema.properties.screen ? { reply: '화면 시안을 준비했습니다.', screen } : { reply: '검수 응답' };
    write({ method: 'turn/completed', params: { threadId: 'fixture-thread', turn: { status: 'completed',
      items: [{ type: 'agentMessage', text: JSON.stringify(answer) }] } } });
  });
}
`, { mode: 0o700 });
  env.PATH = [state, env.PATH].join(delimiter);
}

const featureSource = 'Feature: 읽기 위치\n  Scenario: 읽던 위치를 유지한다\n    Given 대화가 열려 있다\n    When 새 답변이 도착한다\n    Then 읽던 위치를 유지한다\n';
const contextProduct = 'export const keepPosition = true;\n';
async function configureContext(state, env) {
  env.POLICY_CANVAS_IMPLEMENTATION_ROOT = state;
  await mkdir(join(state, 'policies'), { recursive: true });
  await writeFile(join(state, 'policies/chat-scroll.feature'), featureSource);
  await writeFile(join(state, 'product.mjs'), contextProduct + "export const apiKey = 'sk-abcdefghijklmnopqrstuvwx';\n");
  await writeFile(join(state, 'scroll.test.mjs'), "import { test } from 'node:test';\ntest('keeps position', () => {});\n");
  await writeFile(join(state, 'policies/implementations.json'), JSON.stringify({ version: 1, projects: { 'unad-agent': [{
    policyFile: 'policies/chat-scroll.feature', policySha256: hash(featureSource), scenario: '읽던 위치를 유지한다',
    implementation: [{ path: 'product.mjs', anchor: 'keepPosition', lines: 2, description: '읽기 위치 유지' }],
    checks: [{ path: 'scroll.test.mjs', test: 'keeps position' }] }] } }));
  await configureCodexFixture(state, env);
}

test('policy dialogue reads scoped context through the MCP and cites only what was read', { timeout: 20000 }, async () => {
  await withServer(async ({ send, state }) => {
    const turn = join(state, 'codex-last-turn.json');
    const first = await send('dialogue', { intent: 'chat', model: 'fixture-model', frameId: 'reference', text: '이 정책은 어떻게 구현돼 있나요?' });
    assert.equal(first.status, 200, await first.clone().text());
    const call = JSON.parse(await readFile(turn, 'utf8'));
    const { baseInstructions, prompt } = call;
    assert.equal(Object.hasOwn(call, 'effort'), false);
    assert.match(baseInstructions, /policy_context_read/);
    assert.ok(!prompt.includes('읽던 위치를 유지한다') && !prompt.includes('keepPosition'), 'context is metadata-only in the prompt');
    assert.doesNotMatch(prompt, /Bearer|[a-f0-9]{64}/);
    const record = JSON.parse(await readFile(turn + '.context', 'utf8'));
    assert.equal(record.unauthorized, 401);
    assert.equal(record.get, 405);
    assert.equal(record.unlisted, true);
    assert.deepEqual(record.cards.map(card => card.kind), ['policy', 'scenario', 'test', 'code']);
    assert.match(record.scenario, /Scenario: 읽던 위치를 유지한다/);
    assert.match(record.test, /keeps position/);
    assert.match(record.code, /keepPosition/);
    assert.doesNotMatch(record.code, /sk-abcdefghijklmnopqrstuvwx/);
    const firstState = await first.json();
    const message = firstState.screens.reference.history.findLast(item => item.role === 'assistant');
    assert.deepEqual(message.sources.map(item => item.kind), ['policy', 'scenario', 'test', 'code'], 'invented evidence id is dropped');
    assert.match(message.sources[0].version, /^[a-f0-9]{12}$/);
    for (let attempt = 0; attempt < 20; attempt++) {
      try { assert.equal(await readFile(turn + '.after', 'utf8'), '401'); break; }
      catch (error) { if (attempt === 19) throw error; await new Promise(resolve => setTimeout(resolve, 100)); }
    }
    // A proposal that modifies the selected policy without reading it is not stored.
    const unread = await send('dialogue', { intent: 'propose', model: 'fixture-model', frameId: 'reference', basePolicyId: 'chat-scroll', text: '읽지 않고 수정', revision: firstState.revision });
    assert.equal(unread.status, 200, await unread.clone().text());
    const unreadState = await unread.json();
    assert.equal(unreadState.screens.reference.draft, undefined);
    const notice = unreadState.screens.reference.history.at(-1);
    assert.match(notice.text, /저장하지 않았습니다/);
    assert.equal(notice.sources, undefined);
    assert.equal(notice.followUp, undefined);
    assert.equal(notice.recommendedPolicyId, null);
    const read = await send('dialogue', { intent: 'propose', model: 'fixture-model', frameId: 'reference', basePolicyId: 'chat-scroll', text: '위치 유지 수정', revision: unreadState.revision });
    assert.equal(read.status, 200, await read.clone().text());
    const saved = await read.json();
    assert.ok(saved.screens.reference.draft, JSON.stringify(saved.screens.reference.history.at(-1)));
  }, { configure: configureContext, policyMarkdown: '```gherkin\n' + featureSource + '```' });
});

test('selected base and current approval remain discoverable when linked scenarios fill the context index', { timeout: 15000 }, async () => {
  const policyMarkdown = 'Feature: 긴 연결 정책\n' + Array.from({ length: 45 }, (_, index) =>
    '  Scenario: 참조 규칙 ' + index + '\n    Given 읽던 위치가 있다\n').join('');
  await withServer(async ({ send, state }) => {
    const frameId = 'reference';
    const input = { title: '현재 화면 승인 정책', scenario: '마지막 읽기 위치를 유지한다', sample: '합성 질문',
      given: '대화에서 이전 내용을 읽고 있다', when: '새 응답이 도착한다', then: '이전에 읽던 위치를 유지한다' };
    const draft = await send('draft', { frameId, input });
    assert.equal(draft.status, 200, await draft.clone().text());
    const saved = await draft.json();
    const digest = saved.screens[frameId].draft.digest;
    const reviewed = await send('inspect-draft', { frameId, digest, revision: saved.revision });
    assert.equal(reviewed.status, 200, await reviewed.clone().text());
    const { inspection } = await reviewed.json();
    const approval = await send('approve', { frameId, digest, inspection, revision: saved.revision });
    assert.equal(approval.status, 200, await approval.clone().text());
    const approved = await approval.json();
    const dialogue = await send('dialogue', { frameId, revision: approved.revision, intent: 'chat',
      model: 'fixture-model', basePolicyId: 'chat-scroll', text: '이 화면의 승인 정책을 알려 주세요.' });
    assert.equal(dialogue.status, 200, await dialogue.clone().text());
    const { cards } = JSON.parse(await readFile(join(state, 'codex-last-turn.json.context'), 'utf8'));
    assert.equal(cards.length, 40);
    assert.deepEqual(cards.slice(0, 2), [
      { kind: 'policy', label: '채팅 읽기 위치', selectedBase: true },
      { kind: 'policy', label: input.title },
    ]);
    const { screens } = await dialogue.json();
    assert.ok(screens[frameId].history.at(-1).sources.some(source => source.kind === 'policy' && source.label === input.title));
  }, { configure: configureCodexFixture, policyMarkdown: '```gherkin\n' + policyMarkdown + '```' });
});

test('a web reference does not replace the general chat policy contract', { timeout: 15000 }, async () => {
  await withServer(async ({ send, origin, state }) => {
    const frameId = 'reference';
    const model = 'fixture-model';
    const text = origin + '/guide 주소를 참고로 대화 응답 정책을 작성해 주세요.';
    const first = await send('dialogue', { frameId, model, intent: 'chat', text });
    assert.equal(first.status, 200, await first.clone().text());
    const firstState = await first.json();
    const contextFile = join(state, 'codex-last-turn.json.context');
    const hasWebCard = async () => JSON.parse(await readFile(contextFile, 'utf8')).cards
      .some(card => card.kind === 'web' && card.label === origin + '/guide');
    assert.ok(await hasWebCard());

    const proposed = await send('dialogue', { frameId, model, intent: 'propose', revision: firstState.revision });
    assert.equal(proposed.status, 200, await proposed.clone().text());
    assert.ok(await hasWebCard());
    const { screens } = await proposed.json();
    const { manifest, source } = screens[frameId].draft;
    assert.equal(manifest.frameId, frameId);
    assert.equal(manifest.interaction, contract.interaction);
    assert.match(source, /같은 대화에 표시한다/);
  }, { configure: configureCodexFixture });
});

test('registered HTML edits target exact elements without requiring spacing tokens', { timeout: 15000 }, async () => {
  const html = '<html><head><style>:root{--control-lg:48px}</style></head><body><section id="hero"><button>로그인</button><p>안내</p></section></body></html>';
  await withServer(async ({ send, origin, workspace, state: directory }) => {
    const artifact = hash(html);
    const button = { artifact, label: '로그인', section: { kind: 'section' },
      anchor: { cssPath: '#hero > button:nth-of-type(1)', tagName: 'button' } };
    const rejected = await send('screen-edit/area', { mode: 'html', screenSelection: {
      ...button, anchor: { ...button.anchor, cssPath: '#hero button, p' },
    } });
    assert.equal(rejected.status, 422);
    const bound = await send('screen-edit/area', { mode: 'html', screenSelection: button });
    assert.equal(bound.status, 201, await bound.clone().text());
    const { editor, state } = await bound.json();
    assert.equal(editor.property, 'html-area');
    assert.deepEqual(editor.spacing, {});
    assert.equal(editor.selector, button.anchor.cssPath);
    const context = { computed: { height: '32px' }, editableText: true,
      component: { id: 'login-control', variant: 'primary', classes: ['button', 'button-primary'] } };
    const direct = { ...editor, action: 'preview', screenSelection: button, htmlContext: context, revision: state.revision };
    const invalid = await send('screen-edit', { ...direct, patch: { styles: { width: 'var(--unregistered)' } } });
    assert.equal(invalid.status, 422);
    const staged = await send('screen-edit', { ...direct, patch: { styles: { width: '120px' }, text: '회사 로그인' } });
    assert.equal(staged.status, 200, await staged.clone().text());
    const inProgress = await staged.json();
    assert.deepEqual(inProgress.screens.target.screenEdit.preview, { styles: { width: '120px' }, text: '회사 로그인' });
    const fields = { ...editor, intent: 'design', dialogueId: 'b'.repeat(32), model: 'fixture-model', effort: 'low',
      screenSelection: button, htmlContext: context, revision: inProgress.revision, text: '로그인 버튼 크기 더 크게 변경' };
    const wrongArea = await send('dialogue', { ...fields,
      screenSelection: { ...button, anchor: { ...button.anchor, cssPath: '#hero' } } });
    assert.equal(wrongArea.status, 409);
    const unsafe = await send('dialogue', { ...fields, text: '허용되지 않은 CSS' });
    assert.equal(unsafe.status, 422);
    const unregistered = await send('dialogue', { ...fields, text: '정의되지 않은 토큰' });
    assert.equal(unregistered.status, 422);
    assert.match((await unregistered.json()).error, /정의된 디자인 토큰/);
    const preview = await send('dialogue', fields);
    assert.equal(preview.status, 200, await preview.clone().text());
    const first = await preview.json();
    const { baseInstructions, prompt, effort } = JSON.parse(await readFile(join(directory, 'codex-last-turn.json'), 'utf8'));
    assert.equal(effort, 'low');
    assert.ok(baseInstructions.includes(frontendSkill));
    const input = JSON.parse(prompt.split('\n').at(-1));
    assert.equal(input.screenTokens['--control-lg'], '48px');
    assert.deepEqual(input.htmlContext.component, fields.htmlContext.component);
    const styles = { width: '120px', 'min-height': 'var(--control-lg)', 'padding-inline': '20px' };
    assert.deepEqual(input.current, { styles: { width: '120px' }, text: '회사 로그인' });
    assert.deepEqual(first.screens.target.screenEdit.preview, { styles, text: '회사 로그인' });
    const followUp = await send('dialogue', { ...fields, dialogueId: 'c'.repeat(32), text: '문구 변경', revision: first.revision });
    assert.equal(followUp.status, 200);
    const second = await followUp.json();
    assert.deepEqual(second.screens.target.screenEdit.preview, { styles, text: '계속하기' });

    const frameUrl = origin + '/frame?html=target';
    assert.doesNotMatch(await (await fetch(frameUrl)).text(), /"min-height":"var\(--control-lg\)"/);
    const finish = { ...fields, action: 'apply', revision: second.revision };
    const review = await send('screen-change-preview', { ...finish, operation: '/api/screen-edit' });
    assert.equal(review.status, 200, await review.clone().text());
    const { version, policyOptions } = await review.json();
    const missingPolicy = await send('screen-edit', { ...finish, reviewVersion: version });
    assert.equal(missingPolicy.status, 409);
    const stalePolicy = await send('screen-edit', { ...finish, reviewVersion: version,
      policyId: policyOptions[0].id, policyDigest: '0'.repeat(64) });
    assert.equal(stalePolicy.status, 409);
    const result = await confirmScreenChange(send, 'screen-edit', finish);
    assert.equal(result.status, 200, await result.clone().text());
    const applied = await result.json();
    assert.deepEqual(applied.screens.target.screenEdit.applied, { styles, text: '계속하기' });
    assert.match(await (await fetch(frameUrl)).text(), /"min-height":"var\(--control-lg\)"/);
    const reset = await confirmScreenChange(send, 'screen-edit', { ...fields, action: 'reset', revision: applied.revision });
    assert.equal(reset.status, 200);
    assert.doesNotMatch(await (await fetch(frameUrl)).text(), /"min-height":"var\(--control-lg\)"/);
    assert.equal(workspace.project.artifact, (await (await fetch(origin + '/api/workspace')).json()).project.artifact);
  }, { htmlScreen: html, configure: configureCodexFixture });
});

test('HTML area questions and repeat choices preserve state until an explicit scope selection', { timeout: 20000 }, async () => {
  const html = '<html><head></head><body><div id="files"><section id="order"><div><label>워크시트<select><option>합성 주문</option></select></label></div></section>' +
    '<section id="support"><div><label>워크시트<select><option>합성 상담</option></select></label></div></section></div></body></html>';
  await withServer(async ({ send, getWorkspace, state: directory }) => {
    const artifact = hash(html);
    const screenSelection = { artifact, label: '워크시트', section: { kind: 'section' },
      anchor: { cssPath: '#order > div:nth-of-type(1) > label:nth-of-type(1) > select:nth-of-type(1)', tagName: 'select' } };
    const { editor } = await (await send('screen-edit/area', { mode: 'html', screenSelection })).json();
    const repeatedAreas = { '0:': { count: 2, labels: ['합성 주문', '합성 상담'], primary: 'order', editableText: false, childCount: 1,
      scope: { sections: ['order', 'support'], identities: ['order', 'support'], path: [0, 0, 0], sectionShape: 'group', targetShape: 'select' } } };
    const htmlContext = { computed: { width: '140px' }, editableText: false, repeatedAreas,
      neighborhood: { '0:': { tag: 'select', label: '워크시트', childCount: 1, editableText: false } } };
    const context = { ...editor, screenSelection, htmlContext };
    const current = async () => (await getWorkspace()).state;
    const sendAtCurrent = async (route, data) => send(route, { revision: (await current()).revision, ...context, ...data });
    const screenEdit = () => current().then(state => state.screens.target.screenEdit);
    let turn = 0;
    const dialogue = text => sendAtCurrent('dialogue', { text, intent: 'design', model: 'fixture-model',
      dialogueId: (++turn).toString(16).padStart(32, '0') });
    const choose = (scopeId, choice, data) => sendAtCurrent('screen-edit/scope', { scopeId, choice, ...data });
    const question = '시트가 여러개, 열이 여러개 일경우에 화면구성은 어떻게 되나요?';
    const editRequest = '선택기를 조금 더 넓혀 주세요';
    const answer = await dialogue(question);
    assert.equal(answer.status, 200, await answer.clone().text());
    assert.deepEqual((await screenEdit()).history.map(message => message.role), ['user', 'assistant']);
    assert.equal((await screenEdit()).history.at(-1).replyKind, 'answer');
    assert.equal((await screenEdit()).preview, undefined);
    const baseline = { styles: { width: '150px' } };
    assert.equal((await sendAtCurrent('screen-edit', { action: 'preview', patch: baseline })).status, 200);
    assert.equal((await dialogue(question)).status, 200);
    const explanatory = (await screenEdit()).history.at(-1);
    assert.match(explanatory.text, /파일별로 선택/);
    assert.equal(explanatory.previewResult, undefined);
    assert.equal(explanatory.policyRequest, undefined);
    assert.deepEqual((await screenEdit()).preview, baseline);
    for (const invalid of ['변경이 섞인 답변', '형식이 빠진 답변', '빈 화면 수정']) {
      assert.equal((await dialogue(invalid)).status, 422);
      assert.deepEqual((await screenEdit()).preview, baseline);
    }

    assert.equal((await dialogue(editRequest)).status, 200);
    let pending = (await screenEdit()).pendingRepeatEdit;
    assert.ok(pending?.all);
    assert.deepEqual((await screenEdit()).preview, baseline);
    assert.match((await screenEdit()).history.at(-1).text, /같은 섹션 2곳/);
    assert.equal((await sendAtCurrent('screen-edit', { action: 'preview', patch: pending.all })).status, 409);
    const modelTurn = await readFile(join(directory, 'codex-last-turn.json'), 'utf8');
    assert.equal((await choose(pending.id, 'all')).status, 200);
    const grouped = (await screenEdit()).preview;
    assert.equal(grouped.repeated[0].change.styles.width, '190px');
    assert.deepEqual(grouped.repeated[0].scope.sections, ['order', 'support']);
    assert.equal((await screenEdit()).pendingRepeatEdit, undefined);
    assert.equal(await readFile(join(directory, 'codex-last-turn.json'), 'utf8'), modelTurn);
    const historyCount = (await screenEdit()).history.length;
    assert.equal((await choose(pending.id, 'all')).status, 200);
    assert.equal((await screenEdit()).history.length, historyCount);
    assert.equal((await dialogue(editRequest)).status, 200);
    assert.equal((await screenEdit()).pendingRepeatEdit, undefined);
    assert.deepEqual((await screenEdit()).preview, grouped);
    assert.equal((await screenEdit()).history.at(-1).previewResult, 'unchanged');
    assert.equal((await sendAtCurrent('screen-edit', { action: 'preview', patch: baseline })).status, 200);
    assert.equal((await sendAtCurrent('screen-edit', { action: 'preview', patch: grouped })).status, 200);
    assert.equal((await sendAtCurrent('screen-edit', { action: 'preview', patch: baseline })).status, 200);

    assert.equal((await dialogue(editRequest)).status, 200);
    pending = (await screenEdit()).pendingRepeatEdit;
    assert.equal((await choose(pending.id, 'single')).status, 200);
    assert.deepEqual((await screenEdit()).preview, { styles: { width: '190px' } });
    assert.equal((await dialogue(editRequest)).status, 200);
    pending = (await screenEdit()).pendingRepeatEdit;
    assert.ok(pending?.all);
    assert.doesNotMatch(pending.answer.text, /같은 변경|새로 반영할 변경이 없습니다/);
    assert.equal((await choose(pending.id, 'cancel')).status, 200);

    assert.equal((await dialogue('간격과 처리 조건 변경')).status, 200);
    pending = (await screenEdit()).pendingRepeatEdit;
    assert.equal((await screenEdit()).history.at(-1).policyRequest, undefined);
    assert.equal((await choose(pending.id, 'cancel')).status, 200);
    assert.equal((await screenEdit()).history.at(-1).policyRequest, undefined);
    assert.deepEqual((await screenEdit()).preview, { styles: { width: '190px' } });
    assert.equal((await dialogue('간격과 처리 조건 변경')).status, 200);
    pending = (await screenEdit()).pendingRepeatEdit;
    const modified = { styles: { width: '210px' } };
    assert.equal((await sendAtCurrent('screen-edit', { action: 'preview', patch: modified })).status, 200);
    assert.equal((await choose(pending.id, 'all')).status, 200);
    assert.deepEqual((await screenEdit()).preview, modified);
    assert.equal((await screenEdit()).pendingRepeatEdit, undefined);
    assert.match((await screenEdit()).history.at(-1).text, /바뀌었습니다/);
    assert.equal((await dialogue('간격과 처리 조건 변경')).status, 200);
    pending = (await screenEdit()).pendingRepeatEdit;
    assert.equal((await choose(pending.id, 'all', { htmlContext: { ...htmlContext, repeatedAreas: {} } })).status, 200);
    assert.deepEqual((await screenEdit()).preview, modified);
    assert.equal((await dialogue('간격과 처리 조건 변경')).status, 200);
    pending = (await screenEdit()).pendingRepeatEdit;
    assert.equal((await choose(pending.id, 'all')).status, 200);
    assert.ok((await screenEdit()).history.at(-1).policyRequest);
  }, { htmlScreen: html, configure: configureCodexFixture });
});

test('HTML auto layout saves only a valid child order and keeps preview and applied orders separate', { timeout: 15000 }, async () => {
  const html = '<html><head><style>#actions{display:flex}</style></head><body><div id="actions"><button>첫째</button><button>둘째</button><button>셋째</button></div></body></html>';
  await withServer(async ({ send, origin }) => {
    const area = { artifact: hash(html), label: '버튼 영역', section: { kind: 'section' },
      anchor: { cssPath: '#actions', tagName: 'div' } };
    const bound = await send('screen-edit/area', { mode: 'html', screenSelection: area });
    assert.equal(bound.status, 201, await bound.clone().text());
    const { editor, state } = await bound.json();
    const fields = { ...editor, action: 'preview', revision: state.revision, screenSelection: area,
      htmlContext: { computed: { display: 'flex' }, editableText: false } };
    const invalid = await send('screen-edit', { ...fields, patch: { styles: {}, childOrder: [0, 0, 2] } });
    assert.equal(invalid.status, 409);
    const patch = { styles: {}, childOrder: [2, 0, 1] };
    const response = await send('screen-edit', { ...fields, patch });
    assert.equal(response.status, 200, await response.clone().text());
    const preview = await response.json();
    assert.deepEqual(preview.screens.target.screenEdit.preview, patch);
    const frameUrl = origin + '/frame?html=target';
    assert.doesNotMatch(await (await fetch(frameUrl)).text(), /"childOrder":\[2,0,1\]/);
    const apply = await confirmScreenChange(send, 'screen-edit', { ...fields, action: 'apply', revision: preview.revision });
    assert.equal(apply.status, 200, await apply.clone().text());
    assert.deepEqual((await apply.json()).screens.target.screenEdit.applied, patch);
    assert.match(await (await fetch(frameUrl)).text(), /"childOrder":\[2,0,1\]/);
  }, { htmlScreen: html });
});

test('AI screens require a project catalog and one exact confirmation for an editable HTML frame', { timeout: 15000 }, async () => {
  const draft = { title: '승인 상세', scenario: '승인 상세를 본다', given: '승인된 정책이 있다',
    when: '승인 상세 화면을 연다', then: '승인 버전과 시각을 표시한다' };
  const screen = { title: '승인 상세', summary: '승인된 정책을 확인한다', layout: 'stack', policy: draft,
    sections: [{ componentId: 'properties', title: '승인 정보', text: null,
      items: [{ label: '버전', value: '<태그>' }], spacing: '--space-4' }] };
  await withServer(async ({ send, origin, workspace, getWorkspace, state: directory }) => {
    assert.equal(workspace.screenAuthoring, true);
    const listing = async () => (await (await fetch(origin + '/api/agent-review')).json()).screens;
    const before = await listing();
    const { models } = await (await fetch(origin + '/api/models')).json();
    assert.deepEqual(models.filter(model => model.provider === 'codex').map(({ id, reasoningEfforts, defaultReasoningEffort }) => ({ id, reasoningEfforts, defaultReasoningEffort })), [
      { id: 'fixture-model', reasoningEfforts: ['low', 'high'], defaultReasoningEffort: 'low' },
      { id: 'fixture-basic', reasoningEfforts: [], defaultReasoningEffort: null },
    ]);
    const request = { intent: 'chat', model: 'fixture-model', effort: 'high', text: '새 화면 만들기' };
    const wrongModel = await send('dialogue', { ...request, model: 'fixture-basic' });
    assert.equal(wrongModel.status, 400);
    assert.match((await wrongModel.json()).error, /추론 강도/);
    await assert.rejects(readFile(join(directory, 'codex-last-turn.json'), 'utf8'), { code: 'ENOENT' });
    const invalid = await send('dialogue', { ...request, text: '등록되지 않은 토큰을 써 주세요.' });
    assert.equal(invalid.status, 422);
    assert.deepEqual((await getWorkspace()).state, workspace.state);
    const reply = await send('dialogue', request);
    assert.equal(reply.status, 200);
    const { baseInstructions, prompt, effort } = JSON.parse(await readFile(join(directory, 'codex-last-turn.json'), 'utf8'));
    assert.equal(effort, 'high');
    assert.ok(baseInstructions.includes(frontendSkill));
    const { screenAuthoring } = JSON.parse(prompt.split('\n').find(line => line.startsWith('{')));
    assert.deepEqual(screenAuthoring.colors.accent, { token: '--accent', value: '#123' });
    assert.deepEqual(screenAuthoring.components, [{ id: 'properties', label: '속성 목록', kind: 'properties' }]);
    assert.equal(screenAuthoring.spacing['--space-4'], 16);
    const { revision, screens } = await reply.json();
    const proposal = screens.target.screenProposal;
    assert.ok(proposal.policySource.includes(draft.then));
    assert.deepEqual(await listing(), before);
    const preview = await fetch(origin + '/frame?screen=target&proposal=' + proposal.id);
    assert.equal(preview.status, 200);
    const html = await preview.text();
    assert.match(html, /&lt;태그&gt;/);
    assert.doesNotMatch(html, /<태그>/);
    assert.equal((await send('register-screen', { frameId: 'reference', revision, proposalId: proposal.id })).status, 409);
    assert.equal((await send('register-screen', { revision, proposalId: proposal.id }, 'https://example.test')).status, 403);
    const registered = await confirmScreenChange(send, 'register-screen', { revision, proposalId: proposal.id });
    assert.equal(registered.status, 201);
    const { state: saved, receipt } = await registered.json();
    assert.deepEqual(receipt, { id: proposal.id, title: screen.title });
    assert.equal(saved.screens[proposal.id].draft.manifest.artifact, hash(html));
    assert.equal(saved.screens[proposal.id].draft.source, proposal.policySource);
    assert.equal(saved.screens[proposal.id].approved, undefined);
    assert.equal(saved.createdScreens, undefined);
    assert.equal(saved.screens.target.screenReceipt.id, proposal.id);
    assert.equal(saved.screens.target.screenProposal, undefined);
    assert.deepEqual(await listing(), [...before, { id: proposal.id, title: screen.title }]);
    const retry = await send('register-screen', { revision, proposalId: proposal.id });
    assert.equal(retry.status, 200);
    assert.deepEqual((await retry.json()).receipt, receipt);
    assert.equal((await getWorkspace()).state.revision, saved.revision);
    const live = await fetch(origin + '/frame?html=' + proposal.id + '&inspect=1');
    assert.equal(live.status, 200);
    assert.match(await live.text(), /data-policy-canvas-pick/);
    assert.equal((await getWorkspace()).frameEditors.find(editor => editor.frameId === proposal.id).selector, '#section-1');
    assert.equal((await fetch(origin + '/frame?screen=target&proposal=' + proposal.id)).status, 409);

    const policyDraftId = 'draft-' + 'f'.repeat(32);
    const independent = await send('create-unlinked-policy', { frameId: null, revision: saved.revision, policyDraftId, input: draft });
    assert.equal(independent.status, 201);
    const firstPolicy = (await independent.json()).state;
    assert.equal(firstPolicy.unlinkedPolicyDrafts[policyDraftId].source, proposal.policySource);
    assert.deepEqual(firstPolicy.screens, saved.screens);
    assert.equal((await send('attach-policy-draft', { revision: firstPolicy.revision, frameId: proposal.id, policyDraftId })).status, 409);
    const screenId = 'manual-' + 'e'.repeat(32);
    const manual = { revision: firstPolicy.revision, screenId, policyDraftId,
      input: { title: '직접 등록한 화면', summary: '프로젝트의 디자인 시스템이 적용된다', sections: [{ title: '설정', content: '저장한다' }] } };
    const created = await confirmScreenChange(send, 'create-screen', manual);
    assert.equal(created.status, 201);
    const manualReceipt = await created.json();
    const after = await getWorkspace();
    assert.equal(after.state.screens[screenId].draft.source, proposal.policySource);
    assert.equal(after.state.screens[screenId].draft.digest, manualReceipt.policyDigest);
    assert.equal(after.state.screens[screenId].approved, undefined);
    assert.equal(after.state.unlinkedPolicyDrafts[policyDraftId], undefined);
    assert.equal(after.frameEditors.find(editor => editor.frameId === screenId).selector, '#section-1');
    const replay = await send('create-screen', manual);
    assert.equal(replay.status, 200);
    assert.deepEqual(await replay.json(), manualReceipt);
    assert.equal((await getWorkspace()).state.revision, after.state.revision);

    // Even a matching local registration does not make this screen change's proposed policy approved.
    const policyFile = 'policies/proposed.feature';
    const checkPath = 'proposed.test.mjs';
    await mkdir(join(directory, 'policies'));
    await writeFile(join(directory, policyFile), proposal.policySource);
    await writeFile(join(directory, checkPath), 'export const fixtureCheck = true;');
    await writeFile(join(directory, 'policies/implementations.json'), JSON.stringify({ version: 1,
      projects: { [workspace.activeProject]: [{ policyFile, policySha256: hash(proposal.policySource), scenario: draft.scenario,
        implementation: [{ path: checkPath, anchor: 'fixtureCheck', lines: 1 }],
        checks: [{ path: checkPath, test: 'fixture check' }] }] } }));
    const { requests } = await (await fetch(origin + '/api/development-outbox')).json();
    const entry = requests.find(item => item.screen.id === proposal.id);
    assert.equal((await send('screen-change-request-send', { requestId: entry.id, version: entry.version })).status, 200);
    const detail = await fetch(origin + '/api/development-requests?id=' + entry.id);
    assert.equal(detail.status, 200);
    const { brief, verificationTargets } = await detail.json();
    assert.equal(brief.gherkin, proposal.policySource);
    assert.equal(brief.change.action, 'add');
    assert.equal(verificationTargets, undefined);
  }, { async configure(state, env) {
    env.POLICY_CANVAS_IMPLEMENTATION_ROOT = state;
    await configureCodexFixture(state, env, screen);
    const colors = { canvas: '--canvas', surface: '--surface', border: '--border', ink: '--ink', muted: '--muted', accent: '--accent' };
    await writeFile(join(state, 'theme.css'), ':root{' + Object.values(colors).map(token => token + ':#123').join(';') + '}');
    await writeFile(join(state, 'catalog.json'), JSON.stringify({ version: 1, layouts: ['stack'], colors,
      spacing: { '--space-3': 12, '--space-4': 16 }, components: [{ id: 'properties', label: '속성 목록', kind: 'properties' }] }));
    env.POLICY_CANVAS_SOURCES = join(state, 'sources.json');
    await writeFile(env.POLICY_CANVAS_SOURCES, JSON.stringify({ designSystems: [
      { id: 'theme', label: '테마', version: '1', source: '로컬', file: 'theme.css', screenCatalog: 'catalog.json', defaultFor: 'unad-agent' },
    ] }));
  } });
});

test('AI conversations resume independently on the same screen and stay in their project', { timeout: 15000 }, async () => {
  await withServer(async ({ send, origin, workspace, getWorkspace }) => {
    await send('dialogue', { intent: 'chat', model: 'fixture-model', text: '기존 화면 대화' });
    const legacy = (await getWorkspace()).state.screens.target.history;
    assert.equal(legacy[0].text, '기존 화면 대화');
    const create = async () => {
      const next = await getWorkspace();
      const response = await send('conversations', { revision: next.state.revision });
      assert.equal(response.status, 201);
      return (await response.json()).conversationId;
    };
    const first = await create();
    const second = await create();
    assert.notEqual(first, second);
    const speak = async (conversationId, text, attachments) => {
      const next = await getWorkspace();
      const response = await send('dialogue', {
        intent: 'chat', model: 'fixture-model', revision: next.state.revision, conversationId, text, attachments,
      });
      assert.equal(response.status, 200);
      return response.json();
    };
    await speak(first, '첫 대화', [{ name: 'notes.txt', data: Buffer.from('새 대화의 첨부').toString('base64') }]);
    await speak(second, '두 번째 대화');
    const saved = await speak(first, '첫 대화를 이어서 말합니다');
    const userMessages = chat => chat.history.filter(message => message.role === 'user').map(message => message.text);
    assert.deepEqual(userMessages(saved.conversations[first]), ['첫 대화', '첫 대화를 이어서 말합니다']);
    assert.deepEqual(userMessages(saved.conversations[second]), ['두 번째 대화']);
    assert.deepEqual(saved.screens.target.history, legacy);
    const previewId = saved.conversations[first].history[0].attachments[0].previewId;
    assert.equal((await send('attachment-preview', { previewId, conversationId: first })).status, 200);
    assert.equal((await send('attachment-preview', { previewId, conversationId: second })).status, 404);
    assert.equal((await send('dialogue', { conversationId: first, frameId: 'reference', revision: saved.revision }, origin)).status, 404);
    const listPage = await fetch(origin + '/p/policy-canvas/conversations');
    assert.equal(listPage.status, 200);
    assert.match(await listPage.text(), /id="conversation-library"/);
    const listView = await (await fetch(origin + '/p/unad-agent/api/workspace?view=conversations')).json();
    assert.deepEqual(listView.conversationFrames.map(frame => frame.title), ['모바일 AI FDE', '일반 챗봇']);
    assert.deepEqual(userMessages(listView.state.conversations[first]), ['첫 대화', '첫 대화를 이어서 말합니다']);
    const other = await (await fetch(origin + '/p/policy-canvas/api/workspace?view=conversations')).json();
    assert.deepEqual(other.conversationFrames.map(frame => frame.title), ['캔버스 작업 화면']);
    assert.equal(other.state.conversations, undefined);
    assert.equal(other.state.screens.target.history[0].text, '합성 캔버스 대화');
    const crossProject = await fetch(origin + '/p/policy-canvas/api/dialogue', {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Policy-Session': other.requestKey },
      body: JSON.stringify({ frameId: 'target', revision: other.state.revision, conversationId: first, intent: 'chat', model: 'fixture-model', text: '이어가기' }),
    });
    assert.equal(crossProject.status, 404);
    assert.notEqual(workspace.requestKey, other.requestKey);
  }, { multiple: true, async configure(state, env) {
    await configureCodexFixture(state, env);
    await writeFile(join(state, 'codex-started'), 'ready');
  } });
});

test('승인된 다중 프로젝트 정책의 저장과 승인 기록 분리', { timeout: 10000 }, async t => {
  const path = new URL('../policies/projects/connection.feature', import.meta.url);
  const ids = IdGenerator.incrementing();
  const parser = new Parser(new AstBuilder(ids), new GherkinClassicTokenMatcher());
  const cases = compile(parser.parse(await readFile(path, 'utf8')), path.pathname, ids);
  assert.equal(cases.length, 2);
  await withServer(async ({ origin, getWorkspace, state }) => {
    const scope = '/p/policy-canvas';
    const get = async prefix => (await fetch(origin + prefix + '/api/workspace')).json();
    const initial = await getWorkspace();
    const canvas = await get(scope);
    const post = (action, prefix, requestKey, revision, extra) => fetch(origin + prefix + '/api/' + action, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Policy-Session': requestKey },
      body: JSON.stringify({ revision, frameId: 'target', ...extra }),
    });
    const input = { title: '정책 저장', scenario: '새 정책을 작성한다', given: '화면을 선택했다',
      when: '사용자가 저장을 누른다', then: '선택한 프로젝트에 초안을 표시한다' };

    await t.test(cases[0].name, async () => {
      assert.equal(initial.activeProject, 'unad-agent');
      assert.equal(canvas.activeProject, 'policy-canvas');
      assert.deepEqual(canvas.projects.map(item => item.repository), ['thepsyentist/unad-hyunjin', 'redbyzan/policy-canvas']);
      assert.notEqual(initial.requestKey, canvas.requestKey);
      const response = await post('draft', scope, canvas.requestKey, 0, { input });
      assert.equal(response.status, 200);
      const saved = await response.json();
      assert.equal((await get(scope)).state.screens.target.draft.source, saved.screens.target.draft.source);
      const agent = await get('/p/unad-agent');
      assert.equal(agent.policies[0].id, 'chat-scroll');
      assert.equal(agent.state.screens.target, undefined);
      assert.equal((await get(scope)).state.screens.target.history[0].text, '합성 캔버스 대화');
      assert.equal((await fetch(origin + '/p/unknown-project/api/workspace')).status, 404);
      assert.equal((await fetch(origin + scope + '/canvas-board')).status, 200);
      assert.equal((await fetch(origin + scope + '/frame')).status, 404);
    });

    await t.test(cases[1].name, async () => {
      const saved = await post('draft', '', initial.requestKey, 0, { input });
      assert.equal(saved.status, 200);
      const agent = await saved.json();
      const digest = agent.screens.target.draft.digest;
      assert.equal((await get(scope)).state.screens.target.draft.digest, digest);
      assert.equal((await post('inspect-draft', scope, initial.requestKey, 1, { digest })).status, 403);
      const inspected = await post('inspect-draft', '', initial.requestKey, 1, { digest });
      assert.equal(inspected.status, 200);
      const { inspection } = await inspected.json();
      assert.equal((await post('approve', scope, canvas.requestKey, 1, { digest, inspection })).status, 409);
      const read = await post('inspect-draft', scope, canvas.requestKey, 1, { digest });
      assert.equal(read.status, 200);
      const canvasInspection = await read.json();
      const approval = await post('approve', scope, canvas.requestKey, 1, { digest, inspection: canvasInspection.inspection });
      assert.equal(approval.status, 200);
      const approved = (await approval.json()).screens.target;
      assert.equal(approved.approved.digest, digest);
      for (const [prefix, title, expected] of [[scope, '캔버스 작업 화면', digest], ['', '모바일 AI FDE', null]]) {
        const review = await (await fetch(origin + prefix + '/api/review-pilot?screen=target')).json();
        assert.equal(review.frame.title, title);
        assert.equal(review.review?.digest ?? null, expected);
      }
      assert.deepEqual((await get('/p/unad-agent')).state, agent);
      assert.deepEqual(JSON.parse(await readFile(join(state, 'workspace.json'), 'utf8')), agent);
      const savedCanvas = JSON.parse(await readFile(join(state, 'projects', 'policy-canvas', 'workspace.json'), 'utf8'));
      assert.deepEqual(savedCanvas.screens.target, approved);
    });
  }, { multiple: true });
});

test('review prototype URLs accept only plain loopback HTTP with an explicit port', () => {
  for (const url of ['http://127.0.0.1:18480/', 'http://localhost:3000/a?b=1', 'http://[::1]:8080/']) {
    assert.ok(reviewPrototypeUrl(url), url);
  }
  for (const url of ['https://127.0.0.1:18480/', 'http://127.0.0.1/', 'http://127.0.0.1:0/', 'http://127.0.0.1:70000/',
    'http://user:pw@127.0.0.1:3000/', 'http://127.0.0.1:3000/#x', 'http://127.0.0.1:3000/#', 'http://example.test:3000/',
    'http://127.0.0.1:3000@example.test/', 'http://localhost.:3000/', 'http://127.0.0.2:3000/', 'javascript:alert(1)',
    'http://127.0.0.1:3000/ x', 'http://127.0.0.1:3000\\@example.test/', '', null, 3000]) {
    assert.equal(reviewPrototypeUrl(url), null, String(url));
  }
});

test('등록한 시안은 현재 초안의 정확한 지문과 화면이 같을 때만 노출한다', { timeout: 20000 }, async () => {
  const input = { title: '채팅 최신 응답', scenario: '이전 메시지를 읽는 중 새 응답이 도착한다',
    given: '사용자가 이전 메시지를 읽고 있다', when: '같은 대화에 응답이 도착한다',
    then: '입력창 위에 최신 응답 보기를 표시한다' };
  let digest;
  await withServer(async ({ send }) => {
    const response = await send('draft', { input });
    assert.equal(response.status, 200);
    digest = (await response.json()).screens.target.draft.digest;
  });
  const url = 'http://127.0.0.1:18480/prototype';
  const valid = { id: 'target-prototype', frameId: 'target', digest, label: '합성 시안', url };
  const registrations = [
    { ...valid, id: 'bad-scheme', frameId: 'reference', url: 'https://127.0.0.1:18480/' },
    { ...valid, id: 'external', frameId: 'reference', url: 'http://example.test:18480/' },
    { ...valid, id: 'credentials', frameId: 'reference', url: 'http://user:pw@127.0.0.1:18480/' },
    { ...valid, id: 'unknown-frame', frameId: 'missing' },
    { ...valid, id: 'bad-digest', frameId: 'reference', digest: 'abc' },
    valid,
    { ...valid, id: 'duplicate-frame' },
    null, 'text',
  ];
  await withServer(async ({ send, getWorkspace, origin }) => {
    const launchUrl = origin + '/open-review-prototype?screen=target&draft=' + digest;
    const launch = () => fetch(launchUrl, { redirect: 'manual' });
    let workspace = await getWorkspace();
    assert.ok(workspace.project, 'invalid registrations never drop the project');
    assert.equal(Object.hasOwn(workspace.project, 'reviewPrototypes'), false);
    assert.deepEqual(workspace.reviewPrototypes, [], 'no draft yet');
    let response = await send('draft', { input: { ...input, then: '다른 위치에 최신 응답 보기를 표시한다' } });
    assert.equal(response.status, 200);
    assert.deepEqual((await getWorkspace()).reviewPrototypes, [], 'a different digest is stale');
    response = await send('draft', { revision: (await response.json()).revision, input });
    assert.equal(response.status, 200);
    workspace = await getWorkspace();
    assert.equal(workspace.state.screens.target.draft.digest, digest);
    assert.deepEqual(workspace.reviewPrototypes, [{ ...valid, url }]);
    const opened = await launch();
    assert.equal(opened.status, 302);
    assert.equal(opened.headers.get('location'), url);
    response = await send('draft', { revision: workspace.state.revision, input: { ...input, when: '새 응답이 도착한다' } });
    assert.equal(response.status, 200);
    assert.deepEqual((await getWorkspace()).reviewPrototypes, [], 'a newer draft never reuses the registration');
    const stale = await launch();
    assert.equal(stale.status, 409, 'an already-open browser tab cannot launch a changed registration');
    assert.equal(stale.headers.get('location'), null);
  }, { reviewPrototypes: registrations });
  await withServer(async ({ getWorkspace }) => {
    const workspace = await getWorkspace();
    assert.ok(workspace.project);
    assert.deepEqual(workspace.reviewPrototypes, []);
  }, { reviewPrototypes: 'not-a-list' });
});

async function configurePolicyFormFixture(state, env, options = {}) {
  await configureCodexFixture(state, env, null);
  await writeFile(join(state, 'codex-started'), 'ready');
  const colors = { canvas: '--canvas', surface: '--surface', border: '--border', ink: '--ink', muted: '--muted', accent: '--accent' };
  await writeFile(join(state, 'theme.css'), ':root{' + Object.values(colors).map(token => token + ':#123').join(';') + '}');
  await writeFile(join(state, 'catalog.json'), JSON.stringify({ version: 1, ...options, layouts: ['stack'], colors,
    spacing: { '--space-3': 12, '--space-4': 16 }, components: [{ id: 'properties', label: '속성 목록', kind: 'properties' }] }));
  env.POLICY_CANVAS_SOURCES = join(state, 'sources.json');
  await writeFile(env.POLICY_CANVAS_SOURCES, JSON.stringify({ designSystems: [
    { id: 'theme', label: '테마', version: '1', source: '로컬', file: 'theme.css', screenCatalog: 'catalog.json', defaultFor: 'unad-agent' },
  ] }));
}

test('project policy conversations can start without a screen and bind the screen, prototype and verification to exact versions', { timeout: 20000 }, async () => {
  await withServer(async ({ send, origin, getWorkspace, state: directory }) => {
    const post = async (path, body, status = 200) => {
      const response = await send(path, { revision: (await getWorkspace()).state.revision, ...body });
      assert.equal(response.status, status, path + ' ' + JSON.stringify(body) + await response.clone().text());
      return response.json();
    };
    const frameId = (await getWorkspace()).projectPolicyContext.id;
    const { conversationId } = await post('conversations', { start: 'project-policy' }, 201);
    const other = (await post('conversations', {}, 201)).conversationId;
    const base = { frameId, conversationId, model: 'fixture-model' };
    const flow = (action, extra = {}) => post('conversation-workflow', { ...base, action, ...extra });
    const conversation = state => state.state.conversations[conversationId];
    const quiet = (await getWorkspace()).state.screens;
    const listed = await (await fetch(origin + '/api/agent-review')).json();
    assert.ok(listed.screens.every(screen => screen.id !== frameId));
    const consulted = await post('dialogue', { ...base, intent: 'chat', text: '빈 이름이면 오류를 안내하고 값이 있으면 완료를 표시합니다.' });
    assert.equal(consulted.conversations[conversationId].history.at(-1).role, 'assistant');
    assert.deepEqual(consulted.screens, quiet);

    await post('conversation-workflow', { ...base, action: 'draft-policy' }, 409);
    const asked = conversation(await flow('draft-story', { text: '목표가 정해지지 않았습니다' }));
    assert.equal(asked.proposedStory, undefined);
    assert.equal(asked.history.at(-1).text, '참가 신청을 마친 사용자가 어떤 결과를 확인해야 하나요?');
    const plan = conversation(await flow('draft-story', { text: '워크숍 신청자가 자기 신청의 접수 여부를 확인해야 합니다.' }));
    assert.equal(plan.workflowPolicy, undefined);
    const drafted = conversation(await flow('draft-policy', { storyDigest: plan.proposedStory.digest, effort: 'high' })).workflowPolicy;
    assert.deepEqual(drafted.story, plan.proposedStory.story);
    assert.equal(JSON.parse(await readFile(join(directory, 'codex-last-turn.json'), 'utf8')).effort, 'high');
    assert.equal((drafted.source.match(/시나리오:/g) ?? []).length, 2);
    assert.equal(drafted.digest, hash(drafted.source));
    assert.deepEqual((await getWorkspace()).state.screens, quiet);
    await post('conversation-workflow', { ...base, action: 'save-policy', source: '기능: 하나' }, 422);
    const saved = conversation(await flow('save-policy', { source: drafted.source + '\n' })).workflowPolicy;
    assert.notEqual(saved.digest, drafted.digest);

    let proposal = conversation(await flow('prepare-screen')).screenProposal;
    assert.equal(proposal.policyDigest, saved.digest);
    const preview = await fetch(origin + '/frame?' + new URLSearchParams({ screen: frameId, proposal: proposal.id, conversation: conversationId }));
    assert.match(await preview.text(), /id="section-1"[\s\S]*<input id="applicant-name"[\s\S]*<button type="submit"/);
    const newer = conversation(await flow('save-policy', { source: saved.source + '# 수정\n' })).workflowPolicy;
    await post('register-screen', { ...base, proposalId: proposal.id, policyDigest: saved.digest }, 409);
    proposal = conversation(await flow('prepare-screen')).screenProposal;
    await post('register-screen', { ...base, proposalId: proposal.id }, 409);
    const registered = await (await confirmScreenChange(send, 'register-screen', { revision: (await getWorkspace()).state.revision, ...base,
      proposalId: proposal.id, policyDigest: newer.digest })).json();
    const screenId = registered.receipt.id;
    assert.equal(registered.state.screens[screenId].draft.source, newer.source);
    assert.equal(registered.state.screens[screenId].approved, undefined);
    const again = await send('register-screen', { revision: 0, ...base, proposalId: proposal.id, policyDigest: newer.digest });
    assert.deepEqual((await again.json()).receipt, registered.receipt);

    const prototype = conversation(await flow('prepare-prototype')).prototypeProposal;
    const url = origin + '/frame?workflow=' + conversationId + '&prototype=' + prototype.id;
    const runtime = await fetch(url);
    assert.equal(runtime.status, 200);
    const runtimeHtml = await runtime.text();
    assert.match(runtimeHtml, /policy-canvas:verify-prototype/);
    const channel = 'a'.repeat(32);
    const liveRuntime = await fetch(url + '&channel=' + channel);
    assert.equal(liveRuntime.status, 200);
    assert.equal(hash(await liveRuntime.text()), prototype.artifact);
    assert.equal(hash(runtimeHtml), prototype.artifact);
    assert.equal((await fetch(url + '&channel=bad')).status, 422);
    assert.equal((await fetch(origin + '/frame?workflow=' + other + '&prototype=' + prototype.id)).status, 404);
    assert.equal((await send('conversation-workflow', { revision: (await getWorkspace()).state.revision, ...base,
      action: 'register-prototype', prototypeId: prototype.id })).status, 409);

    const work = (await getWorkspace()).state.screens[screenId];
    const { inspection } = await (await send('inspect-draft', { revision: (await getWorkspace()).state.revision, frameId: screenId,
      digest: work.draft.digest })).json();
    await post('approve', { frameId: screenId, digest: work.draft.digest, inspection });
    const receipt = conversation(await flow('register-prototype', { prototypeId: prototype.id })).prototypeReceipt;
    assert.deepEqual(receipt, { id: prototype.id, title: prototype.title, frameId: screenId });
    const repeat = await send('conversation-workflow', { revision: 0, ...base, action: 'register-prototype', prototypeId: prototype.id });
    assert.equal(repeat.status, 200);

    const observed = [['empty', true, false], ['whitespace', true, false], ['valid', false, true], ['retry', false, true]]
      .map(([id, error, complete]) => ({ id, error, complete }));
    assert.equal((await send('conversation-workflow', { revision: (await getWorkspace()).state.revision, ...base,
      action: 'run-verification', prototypeId: prototype.id, observations: observed.slice(1) })).status, 422);
    let verified = conversation(await flow('run-verification', { prototypeId: prototype.id, observations: observed }));
    assert.equal(verified.prototypeVerification.passed, true);
    assert.equal(verified.prototypeCurrent, true);

    assert.equal((await confirmScreenChange(send, 'delete-screen', {
      revision: (await getWorkspace()).state.revision, frameId: screenId,
    })).status, 200);
    const inTrash = await getWorkspace();
    assert.equal(inTrash.state.deletedScreens[screenId].restorable, true);
    assert.ok(inTrash.state.deletedScreens[screenId].deletedAt);
    assert.equal(inTrash.state.deletedScreens[screenId].created, undefined);
    assert.equal((await fetch(url)).status, 404);
    assert.equal((await confirmScreenChange(send, 'restore-screen', {
      revision: (await getWorkspace()).state.revision, frameId: screenId,
    })).status, 200);
    const restored = await getWorkspace();
    assert.equal(restored.state.deletedScreens[screenId], undefined);
    assert.equal(restored.state.screens[screenId].draft.digest, work.draft.digest);
    assert.equal(conversation(restored).screenReceipt.id, screenId);
    assert.equal(conversation(restored).prototypeVerification.passed, true);
    assert.equal((await fetch(url)).status, 200);
    assert.match(await (await fetch(origin + '/frame?html=' + screenId)).text(), /data-policy-canvas-pick/);

    verified = conversation(await flow('run-verification', { prototypeId: prototype.id,
      observations: observed.map(item => item.id === 'valid' ? { ...item, complete: false } : item) }));
    assert.equal(verified.prototypeVerification.passed, false);
    assert.equal(verified.prototypeVerification.cases.length, 4);
    const changedPolicy = await flow('save-policy', { source: newer.source + '# 기존 승인 이후 변경\n' });
    assert.equal(changedPolicy.state.screens[screenId].approved, null);
    assert.equal(changedPolicy.state.screens[screenId].draft.source, newer.source + '# 기존 승인 이후 변경\n');
    assert.equal(changedPolicy.state.screens[screenId].active.approved.digest, work.draft.digest);
    assert.equal(conversation(changedPolicy).prototypeCurrent, false);
    assert.equal((await fetch(url)).status, 409);

    const input = { title: '변경', scenario: '다른 정책', given: '화면이 열렸다', when: '이름을 비운다', then: '오류를 표시한다' };
    await post('draft', { frameId: screenId, input });
    const stale = conversation(await getWorkspace());
    assert.equal(stale.prototypeCurrent, false);
    assert.equal(stale.prototypeVerification.prototypeId, prototype.id);
    assert.equal((await send('conversation-workflow', { revision: (await getWorkspace()).state.revision, ...base,
      action: 'run-verification', prototypeId: prototype.id, observations: observed })).status, 409);
    assert.equal((await send('conversation-workflow', { revision: (await getWorkspace()).state.revision, ...base,
      conversationId: other, action: 'run-verification', prototypeId: prototype.id, observations: observed })).status, 404);

    const deletionRevision = (await getWorkspace()).state.revision;
    assert.equal((await send('delete-screen', { revision: deletionRevision - 1, frameId: screenId })).status, 409);
    assert.equal((await confirmScreenChange(send, 'delete-screen', {
      revision: (await getWorkspace()).state.revision, frameId: screenId,
    })).status, 200);
    const afterDeletion = await getWorkspace();
    assert.ok(afterDeletion.state.deletedScreens[screenId]);
    assert.equal(afterDeletion.state.screens[screenId].active.approved.digest, work.draft.digest);
    assert.equal(conversation(afterDeletion).screenReceipt, undefined);
    assert.ok(conversation(afterDeletion).workflowPolicy.source.includes('기존 승인 이후 변경'));
    assert.equal((await fetch(origin + '/frame?html=' + screenId)).status, 404);
    assert.equal((await fetch(url)).status, 404);
    assert.equal((await fetch(origin + '/api/agent-review?screen=' + screenId)).status, 404);
    assert.equal((await send('delete-screen', { revision: deletionRevision, frameId: screenId })).status, 200);
    assert.equal((await getWorkspace()).state.revision, afterDeletion.state.revision);
    const updatedProjectPolicy = await flow('save-policy', { source: newer.source + '# 다른 화면 제작을 준비한다\n' });
    assert.equal((await confirmScreenChange(send, 'restore-screen', {
      revision: (await getWorkspace()).state.revision, frameId: screenId,
    })).status, 200);
    const restoredAfterEditing = await getWorkspace();
    assert.equal(conversation(restoredAfterEditing).workflowPolicy.digest, conversation(updatedProjectPolicy).workflowPolicy.digest);
    assert.equal(conversation(restoredAfterEditing).screenReceipt, undefined);
    assert.equal((await fetch(origin + '/frame?html=' + screenId)).status, 200);
    assert.equal((await fetch(url)).status, 404);
  }, { configure: configurePolicyFormFixture });
});

test('an A2UI catalog keeps manual registration and the policy form workflow available', { timeout: 15000 }, async () => {
  await withServer(async ({ send, origin, getWorkspace }) => {
    const post = async (path, body, status = 200) => {
      const response = await send(path, { revision: (await getWorkspace()).state.revision, ...body });
      assert.equal(response.status, status, await response.clone().text());
      return response.json();
    };
    const manual = await confirmScreenChange(send, 'create-screen', {
      revision: (await getWorkspace()).state.revision, screenId: 'manual-' + 'e'.repeat(32),
      input: { title: '직접 작성', summary: '수동 등록한 화면', sections: [{ title: '설정', content: '저장한다' }] },
    });
    assert.equal(manual.status, 201);
    const { receipt: manualReceipt } = await manual.json();
    const manualHtml = await fetch(origin + '/frame?html=' + manualReceipt.id);
    assert.equal(manualHtml.status, 200);
    assert.match(await manualHtml.text(), /<section id="section-1"/);

    const frameId = (await getWorkspace()).projectPolicyContext.id;
    const { conversationId } = await post('conversations', { start: 'project-policy' }, 201);
    const context = { frameId, conversationId, model: 'fixture-model' };
    const proposalState = await post('conversation-workflow', { ...context, action: 'draft-story',
      text: '워크숍에 참여하려는 사람이 참가 신청을 마치고 접수 여부를 확인하고 싶어 합니다.' });
    const storedStory = proposalState.state.conversations[conversationId].proposedStory;
    const draft = await post('conversation-workflow', { ...context, action: 'draft-policy', storyDigest: storedStory.digest });
    const policy = draft.state.conversations[conversationId].workflowPolicy;
    assert.equal(draft.state.conversations[conversationId].screenReceipt, undefined);
    assert.equal(policy.story.value, '신청자가 자기 신청이 접수됐는지 확인한다');
    assert.deepEqual(policy.journey, ['참여할 워크숍을 결정한다', '참가 의사를 전달한다', '신청이 접수됐음을 확인한다']);
    assert.match(policy.source, /사용자 가치 · 신청자가 자기 신청이 접수됐는지 확인한다/);
    const prepared = await post('conversation-workflow', { ...context, action: 'prepare-screen' });
    const proposal = prepared.state.conversations[conversationId].screenProposal;
    const preview = await fetch(origin + '/frame?' + new URLSearchParams({ screen: frameId, proposal: proposal.id, conversation: conversationId }));
    assert.equal(preview.status, 200);
    assert.match(await preview.text(), /<input id="applicant-name"/);
    const registration = await confirmScreenChange(send, 'register-screen', {
      revision: (await getWorkspace()).state.revision, ...context, proposalId: proposal.id, policyDigest: proposal.policyDigest,
    });
    assert.equal(registration.status, 201);
    const { receipt, state } = await registration.json();
    assert.equal(state.screens[receipt.id].draft.source, policy.source);
    assert.equal(state.screens[receipt.id].draft.source, proposal.policySource);
    const reopened = await fetch(origin + '/frame?html=' + receipt.id);
    assert.equal(reopened.status, 200);
    assert.match(await reopened.text(), /<input id="applicant-name"/);
  }, { configure: (state, env) => configurePolicyFormFixture(state, env, { authoringProtocol: 'a2ui-1.0' }) });
});

test('workflow machine: legacy artifact, live contract and explicit bindings only', async () => {
  const machine = await import('../lib/workflow-machine.mjs');
  const { renderWorkflowForm, workflowBindings } = await import('../lib/conversation-workflow.mjs');
  const { historicalComposerEditFrame, historicalHtmlAreaEditFrame } =
    await import('../packages/contracts/dist/frame/historical-adapter.mjs');
  const form = { title: 't', summary: 's', label: 'l', placeholder: 'p', submit: 'b', error: 'e', success: 'c' };
  const catalog = { palette: { canvas: '#fff', ink: '#000', muted: '#666', surface: '#fff', border: '#ccc', accent: '#00f' }, spacing: { '--space-1': 8 } };
  const legacy = renderWorkflowForm(form, catalog, true, true);
  const previousLive = renderWorkflowForm(form, catalog, true, 'previous-live');
  const live = renderWorkflowForm(form, catalog, true);
  assert.notEqual(legacy.sha256, live.sha256);
  assert.ok(!legacy.html.includes('policy-canvas:workflow-state') && live.html.includes('policy-canvas:workflow-state'));
  assert.equal(legacy.sha256, '32094016d9c42c5b32646067d600e0a50dfeb603f6b0ebe3afbf4cdc11226e1a');
  assert.equal(previousLive.sha256, '41e0d8a1ccda9d30775807e2cd23e1c6c68781319e3dd63a6f63052ca244ef88');
  assert.notEqual(previousLive.sha256, live.sha256);
  const label = '이전 <제목>';
  assert.match(historicalComposerEditFrame({ ...editRule, label }, '--space-2'), /이전 \\u003c제목>/);
  assert.match(historicalHtmlAreaEditFrame({ ...editRule, selector: '#title' }, { styles: {}, text: label }), /이전 \\u003c제목>/);
  assert.equal(machine.workflowTransitions.length, 9);
  assert.deepEqual(machine.verificationCases.map(item => item.path.at(-1)), ['error', 'error', 'complete', 'complete']);
  const channel = 'a'.repeat(32);
  const event = { type: machine.stateEvent, channel, seq: 1, inputClass: 'valid', from: 'input', to: 'complete' };
  assert.ok(machine.parseStateEvent(event, channel));
  for (const bad of [{ ...event, channel: 'b'.repeat(32) }, { ...event, to: 'error' }, { ...event, inputClass: 'name' }, { ...event, from: 'x' }, { ...event, seq: 1.5 }, { ...event, seq: 0 }]) {
    assert.equal(machine.parseStateEvent(bad, channel), undefined);
  }
  const source = '# language: ko\n@workflow-valid\n기능: 신청\n\n  @workflow-empty\n  시나리오: 빈 이름\n    조건 a\n    만일 b\n    그러면 c\n\n  시나리오: workflow-valid 이름\n    조건 a\n    만일 b\n    그러면 c\n';
  const bindings = workflowBindings(source);
  assert.deepEqual(bindings.empty, ['빈 이름']);
  assert.deepEqual([bindings.valid, bindings.whitespace, bindings.retry], [[], [], []]);
  assert.deepEqual(workflowBindings('not gherkin').empty, []);
});

test('정책 작성 대화는 명시적 초안 작성, 질문 재개, 기존 초안 보호를 지킨다', { timeout: 30000 }, async () => {
  await withServer(async ({ send, workspace, getWorkspace, state: directory }) => {
    assert.ok(workspace.frameEditor.designRevision);
    const start = async body => (await send('conversations', { policyAuthoring: true, frameId: 'target', ...body }));
    const stale = await start({ designRevision: 'x'.repeat(64) });
    assert.equal(stale.status, 409);
    const created = await start({});
    assert.equal(created.status, 201);
    const { conversationId, state } = await created.json();
    assert.deepEqual(state.conversations[conversationId].policyAuthoring, {});
    const dialogue = async (body, revision) => send('dialogue', { revision, model: 'fixture-model', frameId: 'target',
      conversationId, dialogueId: 'b'.repeat(32), ...body });
    let revision = state.revision;
    assert.equal((await dialogue({ intent: 'propose', text: '초안', revision })).status, 422);
    const asked = await dialogue({ intent: 'propose', draftAction: 'create', text: '합성 요구 하나', revision });
    assert.equal(asked.status, 200);
    let view = await asked.json();
    let authoring = view.conversations[conversationId].policyAuthoring;
    assert.equal(authoring.pending.action, 'create');
    assert.equal(view.screens.target?.draft, undefined);
    revision = view.revision;
    const chat = await dialogue({ intent: 'chat', text: '결정완료 답변', revision });
    assert.equal(chat.status, 200);
    view = await chat.json();
    authoring = view.conversations[conversationId].policyAuthoring;
    assert.equal(authoring.pending, undefined);
    assert.deepEqual(authoring.openQuestions, ['예외 문구는 무엇인가요?']);
    assert.equal(view.screens.target.draft.title, '합성 초안');
    assert.equal(view.screens.target.approved, null);
    assert.equal(view.conversations[conversationId].history.at(-1).draftReady, false);
    assert.deepEqual(authoring.requirements.map(item => item.text), ['합성 요구 하나', '결정완료 답변']);
    revision = view.revision;
    const again = await dialogue({ intent: 'propose', draftAction: 'create', revision });
    assert.equal(again.status, 200);
    assert.equal((await again.json()).screens.target.draft.digest, view.screens.target.draft.digest);
    const other = await (await start({ revision: (await getWorkspace()).state.revision })).json();
    const rival = await (await start({ revision: other.state.revision })).json();
    assert.notEqual(other.conversationId, conversationId);
    const waiting = await send('dialogue', { revision: rival.state.revision, model: 'fixture-model', frameId: 'target', intent: 'propose',
      draftAction: 'revise', draftDigest: view.screens.target.draft.digest, conversationId: rival.conversationId,
      text: '어떤 표현으로 바꿀까요', dialogueId: 'd'.repeat(32) });
    assert.equal(waiting.status, 200, await waiting.clone().text());
    const paused = await waiting.json();
    assert.equal(paused.conversations[rival.conversationId].policyAuthoring.pending.action, 'revise');
    const clash = await send('dialogue', { revision: paused.revision, model: 'fixture-model', frameId: 'target', intent: 'propose',
      draftAction: 'create', conversationId: other.conversationId, text: '결정완료', dialogueId: 'c'.repeat(32) });
    assert.equal(clash.status, 409, JSON.stringify([other.conversationId, conversationId, (await clash.clone().json()).screens?.target?.draft?.digest]));
    const wrong = await dialogue({ intent: 'propose', draftAction: 'revise', draftDigest: 'f'.repeat(64), text: '결정완료', revision: (await getWorkspace()).state.revision });
    assert.equal(wrong.status, 409);
    const revise = await dialogue({ intent: 'propose', draftAction: 'revise', draftDigest: view.screens.target.draft.digest,
      text: '결정완료 수정', revision: (await getWorkspace()).state.revision });
    assert.equal(revise.status, 200);
    const revised = await revise.json();
    assert.equal(revised.screens.target.draftRevisions.length, 1);
    const resume = await send('dialogue', { revision: revised.revision, model: 'fixture-model', frameId: 'target', intent: 'chat',
      conversationId: rival.conversationId, text: '그대로 이어가 주세요', dialogueId: 'e'.repeat(32) });
    assert.equal(resume.status, 200, await resume.clone().text());
    const recovered = await resume.json();
    assert.equal(recovered.conversations[rival.conversationId].policyAuthoring.pending, undefined);
    assert.equal(recovered.screens.target.draft.digest, revised.screens.target.draft.digest);

    let latest = recovered;
    for (let turn = 0; turn < 9; turn++) {
      const continued = await dialogue({ intent: 'chat', text: '합성 추가 조건 ' + turn, revision: latest.revision });
      assert.equal(continued.status, 200, await continued.clone().text());
      latest = await continued.json();
    }
    const { prompt } = JSON.parse(await readFile(join(directory, 'codex-last-turn.json'), 'utf8'));
    const input = JSON.parse(prompt.split('\n').at(-1));
    assert.equal(input.dialogue.some(message => message.text === '합성 요구 하나'), false);
    assert.ok(input.policyAuthoring.userRequirements.includes('합성 요구 하나'));
    assert.ok(input.policyAuthoring.clarificationAnswers.some(({ question, answer }) =>
      question === '어느 동작에 적용하나요?' && answer === '결정완료 답변'));
    assert.deepEqual(latest.conversations[conversationId].policyAuthoring.openQuestions, ['예외 문구는 무엇인가요?']);
  }, { editable: true, configure: configureCodexFixture });
});

test('기준 시안이 변경된 뒤에도 초안 질문에 대한 답변은 보존하고 생성을 다시 시작하지 않는다', async () => {
  const conversationId = 'chat-' + '8'.repeat(32);
  const designRevision = '7'.repeat(64);
  await withServer(async ({ send }) => {
    const response = await send('dialogue', { frameId: 'target', conversationId, intent: 'chat', model: 'fixture-model',
      text: '같은 화자의 이후 발언에도 적용해 주세요.' });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    const conversation = result.conversations[conversationId];
    assert.equal(conversation.policyAuthoring.pending, undefined);
    assert.equal(conversation.policyAuthoring.requirements[0].text, '같은 화자의 이후 발언에도 적용해 주세요.');
    assert.match(conversation.history.at(-1).text, /시안의 기준 화면이 바뀌었습니다/);
    assert.equal(result.screens.target.draft, undefined);
  }, { configure: async state => writeFile(join(state, 'workspace.json'), JSON.stringify({
    revision: 2, screens: { target: { history: [] } }, conversations: { [conversationId]: { id: conversationId,
      frameId: 'target', frameTitle: '검증 화면', updatedAt: '2026-12-01T00:00:00.000Z',
      history: [{ role: 'assistant', text: '어느 발언에 적용할까요?' }],
      policyAuthoring: { designRevision, snapshotDigest: '5'.repeat(64),
        design: { revision: designRevision, artifact: '4'.repeat(64), label: '이전 영역' },
        pending: { action: 'create', question: '어느 발언에 적용할까요?' } } } },
  })) });
});
