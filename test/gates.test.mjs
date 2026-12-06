import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { get } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contract, hash } from '../lib/policy.mjs';

async function withServer(run) {
  const state = await mkdtemp(join(tmpdir(), 'policy-canvas-test-'));
  const project = join(state, 'fixture');
  const html = '<script></script>';
  const catalog = { frames: [
    { id: 'target', title: '모바일 AI FDE', surface: 'AI FDE', capture: true, policyIds: [] },
    { id: 'reference', title: '일반 챗봇', surface: '일반 챗봇', policyIds: ['chat-scroll'] },
  ], policies: [
    { id: 'chat-scroll', title: '채팅 읽기 위치', markdown: '읽던 위치를 유지한다.', scenarios: [] },
  ] };
  const canvas = '<script type="application/json" id="policy-canvas-data">' + JSON.stringify(catalog) + '</script>';
  await mkdir(project);
  await Promise.all([
    writeFile(join(project, 'project.json'), JSON.stringify({ commit: 'a'.repeat(40), artifact: hash(html), contract,
      canvas: { board: hash(canvas), demo: hash(html) } })),
    writeFile(join(project, 'chat.html'), html),
    writeFile(join(project, 'chat-demo.html'), html),
    writeFile(join(project, 'canvas.html'), canvas),
  ]);
  const listener = createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  const child = spawn(process.execPath, ['server.mjs'], {
    env: { ...process.env, POLICY_CANVAS_PORT: String(port), POLICY_CANVAS_STATE: state, POLICY_CANVAS_PROJECT: project },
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
