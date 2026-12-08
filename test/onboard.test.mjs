import { test } from 'node:test';
import { once } from 'node:events';
import { createServer } from 'node:net';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = resolve(fileURLToPath(new URL('..', import.meta.url)), 'scripts/policy-canvas.mjs');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const COMMIT = 'a'.repeat(40);
const png = (() => { const b = Buffer.alloc(40); Buffer.from('89504e470d0a1a0a', 'hex').copy(b); b.writeUInt32BE(13, 8); b.write('IHDR', 12); b.writeUInt32BE(320, 16); b.writeUInt32BE(200, 20); return b; })();
const webp = (() => { const b = Buffer.alloc(40); b.write('RIFF', 0); b.writeUInt32LE(32, 4); b.write('WEBPVP8 ', 8); b.writeUInt16LE(300, 26); b.writeUInt16LE(150, 28); return b; })();
const feature = '# language: ko\n기능: 로그인\n  시나리오: 성공\n    조건 로그인 화면이다\n    만일 올바른 정보를 낸다\n    그러면 홈으로 이동한다\n';
const featureMd = '# 기능: 로그인 정책\n\n## 규칙: 로그인 성공\n\n### 시나리오: 로그인한다\n\n- 조건 로그인 화면이다\n- 만일 올바른 정보를 낸다\n- 그러면 홈으로 이동한다\n';

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'pc-onboard-'));
  for (const dir of ['captures', 'src', 'policies', 'registry']) mkdirSync(join(root, dir));
  writeFileSync(join(root, 'captures/login.png'), png);
  writeFileSync(join(root, 'captures/home.webp'), webp);
  writeFileSync(join(root, 'src/login.tsx'), 'export {}\n');
  writeFileSync(join(root, 'policies/login.feature'), feature);
  // UNAD-shaped registry: registry.json maps ids to .feature.md files.
  writeFileSync(join(root, 'registry/registry.json'), JSON.stringify({ policies: [{ id: 'chat.send', file: 'chat-send.feature.md', status: 'active' }] }));
  writeFileSync(join(root, 'registry/chat-send.feature.md'), featureMd);
  const registry = JSON.parse(readFileSync(join(root, 'registry/registry.json'), 'utf8')).policies.filter(({ status }) => status === 'active').map(({ id, file }) => ({ id: 'registry:' + id, file: 'registry/' + file }));
  const manifest = {
    version: 1, project: { id: 'acme-web', name: 'Acme <Web>', commit: COMMIT },
    frames: [
      { id: 'login', title: '로그인', kind: 'product', notes: '로그인 화면', sources: ['src/login.tsx'], capture: { file: 'captures/login.png', sha256: sha(png) }, policies: ['login-policy', 'registry:chat.send'], designRefs: ['tokens'] },
      { id: 'home', title: '홈', kind: 'component', notes: '홈 변형', sources: ['src/login.tsx'], capture: { file: 'captures/home.webp', sha256: sha(webp) } },
      { id: 'tokens', title: '토큰', kind: 'token', notes: '색상', sources: ['src/login.tsx'], gap: '토큰 미리보기를 캡처하지 못했습니다' },
    ],
    policies: [{ id: 'login-policy', file: 'policies/login.feature' }, ...registry],
    proposals: [{ id: 'login-error', frame: 'login', title: '로그인 실패 안내', scenario: '잘못된 정보', given: '로그인 화면이다', when: '틀린 비밀번호를 낸다', then: '오류 문구가 보인다', evidence: ['src/login.tsx'] }],
    coverage: { standards: [{ id: 'wcag', label: 'WCAG', evidence: [] }, { id: 'tokens', label: '토큰', evidence: ['src/login.tsx'] }], unobserved: [{ item: '결제 오류', reason: '재현 불가' }] },
  };
  write(root, manifest);
  return { root, manifest };
}
const write = (root, manifest) => writeFileSync(join(root, 'manifest.json'), JSON.stringify(manifest));
const run = (root, args) => spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8' });
const clean = root => () => rmSync(root, { recursive: true, force: true });

test('skills install writes both locations, is idempotent, and refuses edited or linked targets without partial writes', t => {
  const { root } = fixture();
  t.after(clean(root));
  assert.equal(run(root, ['skills', 'install']).status, 0);
  const codex = join(root, '.agents/skills/policy-canvas/SKILL.md');
  const claude = join(root, '.claude/skills/policy-canvas/SKILL.md');
  assert.equal(readFileSync(codex, 'utf8'), readFileSync(claude, 'utf8'));
  for (const reference of ['onboarding.md', 'policy-workflow.md']) {
    const file = prefix => join(root, prefix, 'skills/policy-canvas/references', reference);
    assert.equal(readFileSync(file('.agents'), 'utf8'), readFileSync(file('.claude'), 'utf8'));
  }
  assert.equal(run(root, ['skills', 'install']).status, 0);
  writeFileSync(claude, 'edited');
  rmSync(codex);
  const refused = run(root, ['skills', 'install']);
  assert.notEqual(refused.status, 0);
  assert.equal(readFileSync(claude, 'utf8'), 'edited');
  assert.ok(!existsSync(codex), 'no partial write when the other location collides');
  const other = mkdtempSync(join(tmpdir(), 'pc-link-'));
  t.after(clean(other));
  symlinkSync(root, join(other, '.claude'));
  assert.notEqual(run(other, ['skills', 'install']).status, 0);
  assert.ok(!existsSync(join(other, '.agents')));
});

test('onboard builds a deterministic board, preserves exact bytes, and rejects inconsistent manifests', t => {
  const { root, manifest } = fixture();
  t.after(clean(root));
  const first = run(root, ['onboard', '--manifest', 'manifest.json']);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /공백: tokens/);
  assert.match(first.stdout, /미관찰: 결제 오류/);
  assert.match(first.stdout, /근거 파일이 연결된 표준: tokens/);
  assert.match(first.stdout, /증거 없음\(미관찰\): wcag/);
  const config = JSON.parse(readFileSync(join(root, '.policy-canvas/config.json'), 'utf8'));
  const board = readFileSync(join(root, config.projectBuild, 'canvas.html'), 'utf8');
  const data = JSON.parse(/id="policy-canvas-data">([^<]*)</.exec(board)[1]);
  const policy = data.policies.find(item => item.id === 'registry:chat.send');
  assert.equal(policy.markdown, featureMd);
  assert.equal(policy.sourceSha256, sha(featureMd));
  assert.deepEqual(data.frames.map(frame => frame.id), ['login', 'home', 'tokens']);
  assert.deepEqual(data.frames[0].policyIds, ['login-policy', 'registry:chat.send']);
  assert.equal(data.proposals.length, 1);
  assert.ok(!data.policies.some(item => item.id === 'login-error') && !data.frames.some(f => f.policyIds.includes('login-error')));
  assert.ok(board.includes('Acme &lt;Web&gt;') && !board.includes('<Web>'));
  const second = run(root, ['onboard', '--manifest', 'manifest.json']);
  assert.equal(second.status, 0, second.stderr);
  assert.match(second.stdout, /변경 없음/);
  const cases = {
    unknownPolicy: m => { m.frames[1].policies = ['missing']; },
    duplicateFrame: m => { m.frames[1].id = 'login'; },
    badSha: m => { m.frames[0].capture.sha256 = '0'.repeat(64); },
    escape: m => { m.frames[0].sources = ['../outside']; },
    ambiguous: m => { m.proposals[0].then = '오류 문구가 보일 수 있다'; },
    noCaptureNoGap: m => { delete m.frames[2].gap; },
    unknownFrameProposal: m => { m.proposals[0].frame = 'nope'; },
  };
  for (const [name, mutate] of Object.entries(cases)) {
    const bad = structuredClone(manifest);
    mutate(bad);
    write(root, bad);
    assert.notEqual(run(root, ['onboard', '--manifest', 'manifest.json']).status, 0, name);
  }
});

test('onboard preserves a foreign config and the real server shows labelled frames and separate 검토 초안', { timeout: 20_000 }, async t => {
  const { root } = fixture();
  t.after(clean(root));
  mkdirSync(join(root, 'build'));
  writeFileSync(join(root, 'build/project.json'), '{}');
  const probe = createServer();
  await once(probe.listen(0, '127.0.0.1'), 'listening');
  const { port } = probe.address();
  await new Promise(resolveClose => probe.close(resolveClose));
  assert.equal(run(root, ['init', '--project-build', 'build', '--port', String(port)]).status, 0);
  const before = readFileSync(join(root, '.policy-canvas/config.json'), 'utf8');
  const onboarded = run(root, ['onboard', '--manifest', 'manifest.json']);
  assert.equal(onboarded.status, 0, onboarded.stderr);
  assert.equal(readFileSync(join(root, '.policy-canvas/config.json'), 'utf8'), before);
  const directory = /--project-build (\S+)/.exec(onboarded.stdout)[1];
  const dev = spawn(process.execPath, [cli, 'dev', '--project-build', directory], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  const exit = once(dev, 'exit');
  try {
    await Promise.race([once(dev.stdout, 'data'), exit.then(() => { throw new Error('dev exited'); })]);
    const base = 'http://127.0.0.1:' + port;
    const workspace = await (await fetch(base + '/api/workspace')).json();
    assert.equal(workspace.project.name, 'Acme <Web>');
    assert.equal(workspace.activeProject, 'acme-web');
    assert.equal(workspace.proposals[0].label, '검토 초안');
    assert.equal(workspace.proposals[0].source.commit, COMMIT);
    assert.deepEqual(workspace.policies.map(item => item.id).sort(), ['login-policy', 'registry:chat.send']);
    assert.deepEqual(workspace.state.screens, {});
    const canvas = await (await fetch(base + '/canvas-board')).text();
    for (const label of ['제품 화면', '디자인 토큰', '컴포넌트 미리보기', '리비전 aaaaaaaa', '출처 src/login.tsx', '캡처 공백']) assert.ok(canvas.includes(label), label);
  } finally {
    dev.kill('SIGTERM');
    await exit;
  }
});
