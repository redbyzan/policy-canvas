import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AstBuilder, compile, GherkinClassicTokenMatcher, Parser } from '@cucumber/gherkin';
import { IdGenerator } from '@cucumber/messages';

const agent = 'unad-agent';
const canvas = 'policy-canvas';
const projects = [agent, canvas];
const versions = {
  [agent]: ['1'.repeat(40), '2'.repeat(40)],
  [canvas]: ['3'.repeat(40), '4'.repeat(40)],
};
const hash = value => createHash('sha256').update(value).digest('hex');

async function prepareFixtures(root) {
  const builds = [], designSystems = [];
  for (const id of projects) {
    for (const [index, commit] of versions[id].entries()) {
      const version = String(index + 1);
      const key = id + '-v' + version;
      const directory = join(root, key);
      const catalog = { frames: [{ id: 'layout', title: id + ' 화면 ' + version, surface: '제품',
        device: '데스크톱', notes: '검수 화면', capture: true, policyIds: [] }], policies: [] };
      const board = '<body><div id="policy-canvas-viewport"><div id="canvas-world"></div></div>' +
        '<script type="application/json" id="policy-canvas-data">' + JSON.stringify(catalog) + '</script></body>';
      const digest = hash(board);
      await mkdir(directory);
      await Promise.all([
        writeFile(join(directory, 'project.json'), JSON.stringify({ commit, artifact: digest, canvas: { board: digest } })),
        writeFile(join(directory, 'canvas.html'), board),
        writeFile(join(root, key + '.md'), '# DESIGN\n\n승인 검수 기준 ' + version),
      ]);
      builds.push({ id: key, label: key, source: '제품 화면 캡처', directory: key,
        projectId: id, ...(index === 0 && { defaultFor: id }) });
      designSystems.push({ id: key, label: key, source: '제품 디자인 문서', version, file: key + '.md',
        projectId: id, ...(index === 0 && { defaultFor: id }) });
    }
  }
  await mkdir(join(root, 'broken'));
  await writeFile(join(root, 'broken', 'project.json'), JSON.stringify({
    commit: 'a'.repeat(40), artifact: 'b'.repeat(64), canvas: { board: 'b'.repeat(64) },
  }));
  await writeFile(join(root, 'broken', 'canvas.html'), '<body>지문 불일치</body>');
  builds.push({ id: 'broken', label: '손상된 빌드', source: '실패 검수', directory: 'broken' });
  designSystems.push({ id: 'broken', label: '누락된 디자인 파일', source: '실패 검수', version: '0', file: 'missing.md' });
  await writeFile(join(root, 'sources.json'), JSON.stringify({ builds, designSystems }));
  await writeFile(join(root, 'registry.json'), JSON.stringify([
    { id: canvas, name: '정책 캔버스', repository: 'redbyzan/policy-canvas', directory: canvas + '-v1' },
  ]));
}

async function start(root) {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  const child = spawn(process.execPath, ['server.mjs'], {
    env: { ...process.env, POLICY_CANVAS_PORT: String(port), POLICY_CANVAS_STATE: join(root, 'state'),
      POLICY_CANVAS_PROJECT: join(root, agent + '-v1'), POLICY_CANVAS_PROJECTS: join(root, 'registry.json'),
      POLICY_CANVAS_SOURCES: join(root, 'sources.json') },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await Promise.race([once(child.stdout, 'data'), once(child, 'exit').then(() => { throw new Error('서버 시작 실패'); })]);
  return {
    origin: 'http://127.0.0.1:' + port,
    async stop() {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const stopped = once(child, 'exit');
      child.kill();
      await stopped;
    },
  };
}

test('승인된 프로젝트 설정 정책을 두 프로젝트에서 검증한다', { timeout: 20000 }, async t => {
  const feature = new URL('../policies/projects/settings.feature', import.meta.url);
  const ids = IdGenerator.incrementing();
  const parser = new Parser(new AstBuilder(ids), new GherkinClassicTokenMatcher());
  const cases = compile(parser.parse(await readFile(feature, 'utf8')), feature.pathname, ids);
  assert.equal(cases.length, 6);
  const root = await mkdtemp(join(tmpdir(), 'policy-project-settings-'));
  let server;
  let catalog;
  const original = new Map();
  const post = async (path, requestKey, data, status = 200) => {
    const response = await fetch(server.origin + path, {
      method: 'POST', headers: { Origin: server.origin, 'Content-Type': 'application/json', 'X-Policy-Session': requestKey },
      body: JSON.stringify(data),
    });
    const body = await response.json();
    assert.equal(response.status, status, body.error || path);
    return body;
  };
  const read = async path => {
    const response = await fetch(server.origin + path);
    assert.equal(response.status, 200, path);
    return response.json();
  };
  const settings = id => read('/api/projects/' + id + '/settings');
  const workspace = id => read('/p/' + id + '/api/workspace');
  const change = async (id, field, value, expected = 200) => {
    const current = await settings(id);
    return post('/api/projects/' + id + '/settings', current.requestKey, { revision: current.revision, field, value }, expected);
  };
  const policy = (id, snapshot, action, body, status = 200) =>
    post('/p/' + id + '/api/' + action, snapshot.requestKey, { revision: snapshot.state.revision, frameId: 'layout', ...body }, status);
  try {
    await prepareFixtures(root);
    server = await start(root);
    await t.test(cases[0].name, async () => {
      catalog = await read('/api/projects');
      assert.deepEqual(catalog.projects.map(project => project.name), ['U NAD Agent', '정책 캔버스']);
      await post('/api/projects', 'invalid', { revision: catalog.revision, name: '새 프로젝트' }, 403);
      const added = await post('/api/projects', catalog.requestKey, { revision: catalog.revision, name: '새 프로젝트' }, 201);
      assert.equal(added.project.name, '새 프로젝트');
      assert.equal(added.project.build, null);
      assert.equal(added.project.design, null);
      assert.equal(added.project.repository, '');
      assert.equal((await workspace(added.project.id)).state.revision, 0);
      assert.equal((await read('/api/projects')).projects.length, 3);
    });
    await t.test(cases[1].name, async () => {
      for (const id of projects) {
        const { project, builds, designs } = await settings(id);
        assert.equal(project.build.commit, versions[id][0]);
        assert.equal(project.build.source, '제품 화면 캡처');
        assert.equal(project.design.version, '1');
        assert.equal(project.design.source, '제품 디자인 문서');
        assert.match(project.repository, /^[\w-]+\/[\w-]+$/);
        assert.ok(builds.some(item => item.id === id + '-v2'));
        assert.equal(designs.length, 3);
      }
    });
    await t.test(cases[2].name, async () => {
      for (const id of projects) {
        const input = { title: '승인 보존 검수', scenario: '원문을 확인하고 승인한다', given: '기존 화면을 연다',
          when: 'Gherkin 원문을 확인하고 승인한다', then: '기존 화면 버전에 원문 승인을 기록한다' };
        await policy(id, await workspace(id), 'draft', { input });
        const draft = await workspace(id);
        const digest = draft.state.screens.layout.draft.digest;
        const inspection = await policy(id, draft, 'inspect-draft', { digest });
        const before = await policy(id, draft, 'approve', { digest, inspection: inspection.inspection });
        original.set(id, before);
        const changed = await change(id, 'build', id + '-v2');
        assert.equal(changed.project.build.commit, versions[id][1]);
        const review = await read('/p/' + id + '/api/review-pilot?screen=layout');
        assert.equal(review.frame.title, id + ' 화면 2');
        assert.equal(review.review, null);
        assert.deepEqual((await workspace(id)).state, before);
        assert.equal(changed.approvals[0].source, inspection.source);
        assert.equal(changed.approvals[0].commit, versions[id][0]);
        assert.equal(changed.approvals[0].currentBuild, false);
        assert.equal(changed.approvals[0].digest, digest);
        const current = await workspace(id);
        await policy(id, current, 'inspect-draft', { digest }, 409);
      }
    });
    await t.test(cases[3].name, async () => {
      for (const id of projects) {
        const updated = await change(id, 'design', id + '-v2');
        assert.equal(updated.project.design.version, '2');
        assert.equal(updated.project.design.source, '제품 디자인 문서');
        assert.deepEqual((await workspace(id)).state, original.get(id));
      }
    });
    await t.test(cases[4].name, async () => {
      for (const [id, other] of [[agent, canvas], [canvas, agent]]) {
        const previous = await settings(other);
        await change(id, 'repository', 'qa-team/' + id);
        assert.equal((await settings(other)).project.repository, previous.project.repository);
        assert.equal((await workspace(id)).projects.find(item => item.id === id).repository, 'qa-team/' + id);
      }
    });
    await t.test(cases[5].name, async () => {
      for (const id of projects) {
        const previous = await settings(id);
        for (const [field, value] of [['build', 'broken'], ['design', 'broken'], ['repository', '잘못된 주소']]) {
          assert.ok((await change(id, field, value, 422)).error);
          assert.deepEqual(await settings(id), previous);
          assert.deepEqual((await workspace(id)).state, original.get(id));
        }
      }
    });
    await server.stop();
    server = await start(root);
    for (const id of projects) {
      const current = await settings(id);
      assert.equal(current.project.build.commit, versions[id][1]);
      assert.equal(current.project.design.version, '2');
      assert.equal(current.project.repository, 'qa-team/' + id);
      assert.deepEqual((await workspace(id)).state, original.get(id));
    }
    assert.equal((await read('/api/projects')).projects.length, 3);
  } finally {
    await server?.stop();
    await rm(root, { recursive: true, force: true });
  }
});
