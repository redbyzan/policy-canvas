import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { get } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AstBuilder, GherkinClassicTokenMatcher, Parser, compile } from '@cucumber/gherkin';
import { IdGenerator } from '@cucumber/messages';
import { contract, hash } from '../lib/policy.mjs';

async function withServer(run, { multiple = false } = {}) {
  const state = await mkdtemp(join(tmpdir(), 'policy-canvas-test-'));
  const project = join(state, 'fixture');
  const html = '<script></script>';
  const catalog = { frames: [
    { id: 'target', title: '모바일 AI FDE', surface: 'AI FDE', capture: true, policyIds: [] },
    { id: 'reference', title: '일반 챗봇', surface: '일반 챗봇', policyIds: ['chat-scroll'] },
  ], policies: [
    { id: 'chat-scroll', title: '채팅 읽기 위치', markdown: '읽던 위치를 유지한다.', scenarios: [] },
  ] };
  const writeProject = async (directory, data, withDemo = true) => {
    const canvas = '<script type="application/json" id="policy-canvas-data">' + JSON.stringify(data) + '</script>';
    await mkdir(directory);
    await Promise.all([
      writeFile(join(directory, 'project.json'), JSON.stringify({ commit: 'a'.repeat(40), artifact: hash(html), contract,
        canvas: { board: hash(canvas), ...(withDemo ? { demo: hash(html) } : {}) } })),
      writeFile(join(directory, 'canvas.html'), canvas),
      ...(withDemo ? [writeFile(join(directory, 'chat.html'), html), writeFile(join(directory, 'chat-demo.html'), html)] : []),
    ]);
  };
  const registry = join(state, 'registry.json');
  const env = { ...process.env };
  delete env.POLICY_CANVAS_PROJECTS;
  await writeProject(project, catalog);
  if (multiple) {
    await writeProject(join(state, 'canvas'), {
      frames: [{ ...catalog.frames[0], title: '캔버스 작업 화면' }],
      policies: [{ id: 'canvas-project', title: '프로젝트 연결', markdown: '프로젝트를 전환한다.', scenarios: [] }],
    }, false);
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

test('HTTP에서 승인 전에 프레임 생성과 검수를 차단하고 개발 요청 라우트를 제공하지 않는다', { timeout: 10000 }, async () => {
  await withServer(async ({ send, origin }) => {
    for (const action of ['approve', 'run', 'review']) {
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
    snapshot = await valid('draft', { revision: snapshot.revision, input });
    assert.equal(snapshot.screens.target.active.draft.digest, replacement);
    assert.equal(snapshot.screens.target.approved, null);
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
