import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { contract, hash } from '../lib/policy.mjs';
import { operationVersion } from '../lib/operations.mjs';

const feature = [
  '# language: ko',
  '기능: 브라우저 도구 목록 조회',
  '',
  '  시나리오: 도구 목록 확인',
  '    조건 에이전트에 브라우저 도구가 등록되어 있다',
  '    만일 사용자가 도구 목록을 조회한다',
  '    그러면 등록된 도구 ID 목록을 반환한다',
  '',
].join('\n');
const editedFeature = feature.replace('등록된 도구 ID 목록을 반환한다', '도구 이름과 설명을 함께 반환한다');
const expected = { tools: [{ name: 'browser_navigate', description: '브라우저를 제어한다' }] };
const probeRevision = 'e'.repeat(40);

async function withServer(run, { observed = expected, registryExpected = expected, screens = null, registry = null, persistedIssue = null } = {}) {
  const state = await mkdtemp(join(tmpdir(), 'policy-canvas-operations-'));
  const project = join(state, 'fixture');
  const probe = join(state, 'unad-agent');
  const html = '<script></script>';
  const canvas = '<script type="application/json" id="policy-canvas-data">' + JSON.stringify({
    frames: [
      { id: 'target', title: '모바일 AI FDE', surface: 'AI FDE', capture: true, policyIds: [] },
      { id: 'reference', title: '일반 챗봇', surface: '일반 챗봇', policyIds: ['chat-scroll'] },
    ],
    policies: [{ id: 'chat-scroll', title: '채팅 읽기 위치', markdown: '읽던 위치를 유지한다.', scenarios: [] }],
  }) + '</script>';
  await Promise.all([
    mkdir(project).then(() => Promise.all([
      writeFile(join(project, 'project.json'), JSON.stringify({ commit: 'a'.repeat(40), artifact: hash(html), contract,
        canvas: { board: hash(canvas), demo: hash(html) } })),
      writeFile(join(project, 'canvas.html'), canvas),
      writeFile(join(project, 'chat.html'), html),
      writeFile(join(project, 'chat-demo.html'), html),
    ])),
    mkdir(probe).then(() => Promise.all([
      writeFile(join(probe, 'package.json'), JSON.stringify({
        name: 'unad-agent-fixture', private: true,
        scripts: { 'policy:probe:browser-tools-list': 'node probe.mjs', 'policy:probe:health': 'node health.mjs' },
      })),
      writeFile(join(probe, 'probe.mjs'),
        'process.stdout.write(JSON.stringify({ revision: ' + JSON.stringify(probeRevision) +
        ', observed: ' + JSON.stringify(observed) + ' }))\n'),
      writeFile(join(probe, 'health.mjs'), [
        "import { createServer } from 'node:http';",
        "import { once } from 'node:events';",
        "const server = createServer((req, res) => res.end(JSON.stringify({ status: 'ok' })));",
        "server.listen(0, '127.0.0.1');",
        "await once(server, 'listening');",
        "try {",
        "  const response = await fetch('http://127.0.0.1:' + server.address().port + '/healthz');",
        "  console.log(JSON.stringify({ revision: 'e'.repeat(40), observed: await response.json() }));",
        "} finally { server.close(); }",
      ].join('\n')),
    ])),
  ]);
  if (screens) {
    await mkdir(state, { recursive: true });
    await writeFile(join(state, 'workspace.json'), JSON.stringify({ revision: 0, screens }));
  }
  const registryFile = registry ?? {
    'unad-agent': [
      { id: 'browser-tools-list', policyId: 'fde.browser.tools-list', title: '브라우저 도구 목록 조회',
        protocol: 'mcp', operation: 'tools/list', directory: probe, script: 'policy:probe:browser-tools-list',
        feature, expected: registryExpected },
      { id: 'health-endpoint', title: '상태 확인 API', protocol: 'http', operation: 'GET /healthz',
        directory: probe, script: 'policy:probe:health', feature,
        expected: { status: 'ok' }, descriptor: 'HTTP 엔드포인트 GET /healthz 가 200 OK 를 반환한다.' },
    ],
  };
  if (persistedIssue) {
    const [entry] = registryFile['unad-agent'];
    const digest = hash(feature);
    const version = operationVersion(entry, digest);
    const at = '2026-12-08T00:00:00.000Z';
    const operation = {
      draft: { source: feature, digest },
      approved: { digest, version, at },
      review: { version, at, revision: 'd'.repeat(40), digest, observed: expected },
      handoff: { version, repository: 'thepsyentist/unad-hyunjin', issue: persistedIssue },
    };
    await writeFile(join(state, 'workspace.json'), JSON.stringify({ revision: 0, screens: {},
      operations: { [entry.id]: operation } }));
  }
  const registryPath = join(state, 'operation-registry.json');
  await writeFile(registryPath, JSON.stringify(registryFile));
  const gh = join(state, 'gh');
  await writeFile(gh, [
    '#!/bin/bash',
    'path="${*: -1}"',
    'case "$path" in',
    '  */issues*) echo "[]" ;;',
    '  *) printf \'{"full_name":"thepsyentist/unad-hyunjin","private":true,"visibility":"private","has_issues":true,"permissions":{"push":true},"default_branch":"main"}\' ;;',
    'esac',
  ].join('\n'), { mode: 0o700 });
  const env = { ...process.env };
  delete env.POLICY_CANVAS_PROJECTS;
  env.POLICY_CANVAS_LOCAL_HANDOFF = '1';
  env.POLICY_CANVAS_OPERATION_REGISTRY = registryPath;
  env.PATH = [state, env.PATH].join(delimiter);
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
    const send = async (path, body = {}) => {
      const workspace = await (await fetch(origin + '/api/workspace')).json();
      const response = await fetch(origin + '/api/' + path, {
        method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Policy-Session': workspace.requestKey },
        body: JSON.stringify({ revision: workspace.state.revision, ...body }),
      });
      return { status: response.status, payload: await response.json() };
    };
    await run({ send, origin, probe });
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const closed = once(child, 'exit');
      child.kill();
      await closed;
    }
    await rm(state, { recursive: true, force: true });
  }
}

test('도구/API 정책을 작성·승인하고 실행 검증과 전달 파일을 구성한다', { timeout: 20000 }, async () => {
  const screens = { target: { history: [{ role: 'user', text: '기존 화면 대화', createdAt: '2026-12-08T00:00:00.000Z' }] } };
  await withServer(async ({ send, origin }) => {
    const listing = await (await fetch(origin + '/api/operations')).json();
    assert.equal(listing.operations.length, 2);
    const mcp = listing.operations.find(operation => operation.id === 'browser-tools-list');
    const http = listing.operations.find(operation => operation.id === 'health-endpoint');
    assert.equal(mcp.policyId, 'fde.browser.tools-list');
    assert.equal(mcp.protocol, 'mcp');
    assert.equal(mcp.directory, 'unad-agent');
    assert.deepEqual(mcp.work, { approved: false, connected: false, verified: false, review: null });
    assert.equal(http.protocol, 'http');
    assert.equal(http.descriptor, 'HTTP 엔드포인트 GET /healthz 가 200 OK 를 반환한다.');

    assert.equal((await send('operation-verify', { operationId: 'health-endpoint' })).status, 409);

    let state = (await send('operation-draft', { operationId: 'browser-tools-list' })).payload;
    const digest = state.operations['browser-tools-list'].draft.digest;
    assert.equal(state.operations['browser-tools-list'].draft.source, feature);
    assert.equal(state.operations['browser-tools-list'].approved, null);
    // 화면 작업 상태는 그대로 보존된다.
    assert.deepEqual(state.screens.target.history, screens.target.history);

    const viewed = await send('operation-inspect', { operationId: 'browser-tools-list', digest });
    assert.equal(viewed.status, 200);
    assert.equal(viewed.payload.source, feature);
    state = (await send('operation-approve', { operationId: 'browser-tools-list', digest,
      inspection: viewed.payload.inspection })).payload;
    assert.equal(state.operations['browser-tools-list'].approved.digest, digest);
    assert.deepEqual(state.screens.target.history, screens.target.history);

    const verified = await send('operation-verify', { operationId: 'browser-tools-list' });
    assert.equal(verified.status, 200);
    assert.equal(verified.payload.match, true);
    assert.equal(verified.payload.revision, probeRevision);
    assert.deepEqual(verified.payload.observed, expected);

    const preview = await send('operation-handoff-preview', { operationId: 'browser-tools-list' });
    await send('operation-verify', { operationId: 'browser-tools-list' });
    const replay = await send('operation-handoff-preview', { operationId: 'browser-tools-list' });
    assert.equal(replay.payload.id, preview.payload.id);
    assert.equal(preview.status, 200);
    assert.deepEqual(preview.payload.files.sort(),
      ['contract.json', 'manifest.json', 'policy.feature', 'review.json']);
    assert.equal(preview.payload.policyId, 'fde.browser.tools-list');
    assert.deepEqual(preview.payload.target, { id: 'browser-tools-list', protocol: 'mcp', operation: 'tools/list' });
    assert.equal(preview.payload.review.revision, probeRevision);

    // 원문을 고치면 승인과 검증이 무효가 된다(stale review).
    state = (await send('operation-draft', { operationId: 'browser-tools-list', source: editedFeature })).payload;
    assert.equal(state.operations['browser-tools-list'].approved, null);
    assert.equal(state.operations['browser-tools-list'].review, null);
    assert.deepEqual(state.screens.target.history, screens.target.history);
    const editedDigest = state.operations['browser-tools-list'].draft.digest;
    const edited = await send('operation-inspect', { operationId: 'browser-tools-list', digest: editedDigest });
    await send('operation-approve', { operationId: 'browser-tools-list', digest: editedDigest,
      inspection: edited.payload.inspection });
    assert.equal((await send('operation-verify', { operationId: 'browser-tools-list' })).status, 409);
    assert.equal((await send('operation-handoff-preview', { operationId: 'browser-tools-list' })).status, 409);
  }, { screens });
});

test('HTTP 검수기가 실행되고, 성공 후 결과가 바뀌면 같은 요청을 발행하지 못한다', { timeout: 20000 }, async () => {
  await withServer(async ({ send, probe }) => {
    const operationId = 'health-endpoint';
    const state = (await send('operation-draft', { operationId })).payload;
    const digest = state.operations[operationId].draft.digest;
    const viewed = await send('operation-inspect', { operationId, digest });
    await send('operation-approve', { operationId, digest, inspection: viewed.payload.inspection });
    const verified = await send('operation-verify', { operationId });
    assert.equal(verified.payload.match, true);
    assert.deepEqual(verified.payload.observed, { status: 'ok' });
    const preview = await send('operation-handoff-preview', { operationId });
    await writeFile(join(probe, 'health.mjs'),
      "console.log(JSON.stringify({ revision: 'e'.repeat(40), observed: { status: 'unavailable' } }));");
    assert.equal((await send('operation-handoff-submit', { operationId, id: preview.payload.id })).status, 409);
    const failed = await send('operation-verify', { operationId });
    assert.equal(failed.payload.match, false);
    assert.deepEqual(failed.payload.observed, { status: 'unavailable' });
    assert.equal((await send('operation-handoff-preview', { operationId })).status, 409);
  });
});

test('같은 승인으로 제품 리비전을 다시 검수한 뒤 기존 이슈를 재사용한다', { timeout: 20000 }, async () => {
  const issue = { number: 42, url: 'https://github.com/thepsyentist/unad-hyunjin/issues/42',
    commit: 'a'.repeat(40), folderUrl: 'https://github.com/thepsyentist/unad-hyunjin/tree/' + 'a'.repeat(40) };
  await withServer(async ({ send }) => {
    const operationId = 'browser-tools-list';
    const edited = await send('operation-draft', { operationId, source: editedFeature });
    assert.equal(edited.payload.operations[operationId].approved, null);
    const restored = await send('operation-draft', { operationId, source: feature });
    const digest = restored.payload.operations[operationId].draft.digest;
    const original = await send('operation-inspect', { operationId, digest });
    await send('operation-approve', { operationId, digest, inspection: original.payload.inspection });
    const verified = await send('operation-verify', { operationId });
    assert.equal(verified.payload.revision, probeRevision);
    const preview = await send('operation-handoff-preview', { operationId });
    assert.deepEqual(preview.payload.issue, issue);
    const sent = await send('operation-handoff-submit', { operationId, id: preview.payload.id });
    assert.deepEqual(sent.payload, issue);
  }, { persistedIssue: issue });
});

test('등록부 형식이 잘못되면 서버가 시작되지 않는다', { timeout: 20000 }, async () => {
  await assert.rejects(() => withServer(() => {}, {
    registry: { 'unad-agent': [{ id: 'bad entry', title: '형식 오류', protocol: 'mcp', operation: 'tools/list',
      directory: '/tmp', script: 'policy:probe:browser-tools-list; rm -rf', feature, expected: {} }] },
  }), /서버가 시작되지 않았습니다/);
});
