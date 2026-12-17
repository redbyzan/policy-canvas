import { test } from 'node:test';
import { once } from 'node:events';
import { createServer } from 'node:net';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { buildOnboarding } from '../lib/onboard.mjs';
import { hash } from '../lib/policy.mjs';

const cli = resolve(fileURLToPath(new URL('..', import.meta.url)), 'scripts/policy-canvas.mjs');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const COMMIT = 'a'.repeat(40);
const CODEX_THREAD = '01234567-0123-0123-0123-0123456789ab';
const handoffTokenFor = (key, requestId, version, thread = CODEX_THREAD) => createHmac('sha256', key)
  .update(JSON.stringify(['development-approval', thread, 'acme-web', requestId, version])).digest('hex');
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
// Registers one scenario of an approved draft so the server can derive request-scoped verification targets.
function registerVerification(root, source, scenario) {
  writeFileSync(join(root, 'policies/gate.feature'), source);
  writeFileSync(join(root, 'gate.test.mjs'), "import test from 'node:test';\ntest('gate check', () => {});\n");
  writeFileSync(join(root, 'policies/implementations.json'), JSON.stringify({ version: 1, projects: { 'acme-web': [{
    policyFile: 'policies/gate.feature', policySha256: hash(source), scenario,
    implementation: [{ path: 'src/login.tsx', anchor: 'export', lines: 1 }], checks: [{ path: 'gate.test.mjs', test: 'gate check' }] }] } }));
  return [{ policyFile: 'policies/gate.feature', scenario, checks: [{ path: 'gate.test.mjs', test: 'gate check' }] }];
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
  for (const reference of ['onboarding.md', 'policy-workflow.md', 'agent-review.md']) {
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

test('onboard registers isolated HTML-only screens with explicit and automatic section editing', { timeout: 15_000 }, async t => {
  const { root, manifest } = fixture();
  t.after(clean(root));
  manifest.frames = ['login', 'preferences'].map((id, index) => {
    const html = '<!doctype html><html><head><style>:root{--space-3:12px;--space-4:16px}' +
      '#content{padding-block:var(--space-4)}</style></head><body><main id="content">Screen ' + index + '</main></body></html>';
    const file = 'src/' + id + '.html';
    writeFileSync(join(root, file), html);
    const spacing = { '--space-3': 12, '--space-4': 16 };
    const edit = index ? { spacing } : { regions: [{ component: 'content', selector: '#content', label: 'Content',
      property: 'padding-block', baseline: '--space-4', spacing }] };
    return { id, title: id, kind: 'product', notes: id, sources: [file], policies: index ? [] : ['login-policy'],
      html: { file, sha256: sha(html), ...edit } };
  });
  for (const mutate of [
    row => { row.sha256 = '0'.repeat(64); },
    row => { row.regions[0].spacing['--space-4'] = 18; },
    row => { row.regions.push({ ...row.regions[0], component: 'duplicate' }); },
  ]) {
    const bad = structuredClone(manifest);
    mutate(bad.frames[0].html);
    write(root, bad);
    assert.throws(() => buildOnboarding(root, 'manifest.json'));
  }
  write(root, manifest);
  const onboarded = run(root, ['onboard', '--manifest', 'manifest.json']);
  assert.equal(onboarded.status, 0, onboarded.stderr);
  assert.match(onboarded.stdout, /편집 가능한 HTML 화면 2개/);
  const configFile = join(root, '.policy-canvas/config.json');
  const config = JSON.parse(readFileSync(configFile, 'utf8'));
  for (const frame of manifest.frames) {
    const installed = readFileSync(join(root, config.projectBuild, 'screen-' + frame.id + '.html'));
    assert.equal(sha(installed), frame.html.sha256);
  }
  const probe = createServer();
  await once(probe.listen(0, '127.0.0.1'), 'listening');
  config.port = probe.address().port;
  await new Promise(resolveClose => probe.close(resolveClose));
  writeFileSync(configFile, JSON.stringify(config));
  const dev = spawn(process.execPath, [cli, 'dev'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  const exit = once(dev, 'exit');
  try {
    await Promise.race([once(dev.stdout, 'data'), exit.then(() => { throw new Error('dev exited'); })]);
    const origin = 'http://127.0.0.1:' + config.port;
    const { frameEditors, requestKey, state } = await (await fetch(origin + '/api/workspace')).json();
    assert.equal(frameEditors.length, 1);
    assert.equal(frameEditors[0].artifact, manifest.frames[0].html.sha256);
    const frame = await fetch(origin + '/frame?html=preferences&inspect=1');
    assert.equal(frame.status, 200);
    assert.match(frame.headers.get('content-security-policy'), /default-src 'none'.*sandbox allow-scripts allow-forms/);
    const source = await frame.text();
    assert.match(source, /data-policy-canvas-pick/);
    assert.match(source, /const inspect = true/);
    assert.match(source, /Screen 1/);
    assert.doesNotMatch(source, /Screen 0/);
    const ordinary = await (await fetch(origin + '/frame?html=preferences')).text();
    assert.match(ordinary, /const inspect = false/);
    assert.match(ordinary, /event\.target\.closest\(sections\)/);
    assert.equal((await fetch(origin + '/frame?html=missing')).status, 404);
    const screenSelection = { artifact: manifest.frames[1].html.sha256, label: '본문',
      anchor: { cssPath: '#content', stableId: 'content', tagName: 'main' }, section: { kind: 'section', title: '본문' } };
    const bindArea = (property, selection = screenSelection) => fetch(origin + '/api/screen-edit/area', {
      method: 'POST', headers: { Origin: origin, 'X-Policy-Session': requestKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ frameId: 'preferences', revision: state.revision,
        screenSelection: selection, automaticEdit: { property, baselinePx: 16 } }),
    });
    assert.equal((await bindArea('padding-block', { ...screenSelection, artifact: manifest.frames[0].html.sha256 })).status, 409);
    assert.equal((await bindArea('color')).status, 422);
    const binding = await bindArea('padding-block');
    assert.equal(binding.status, 201);
    const { editor } = await binding.json();
    assert.equal(editor.automatic, true);
    assert.equal(editor.selector, '#content');
    assert.equal(editor.baselinePx, 16);
    assert.deepEqual(editor.spacing, { '--space-3': 12, '--space-4': 16 });
    assert.notEqual(frameEditors[0].designRevision, editor.designRevision);
    assert.equal((await fetch(origin + '/frame?edit=preferences&design=' + frameEditors[0].designRevision)).status, 409);
    assert.equal((await fetch(origin + '/frame?edit=preferences&design=' + editor.designRevision)).status, 200);
  } finally {
    dev.kill();
    await exit;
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
    await t.test('MCP records only the exact draft approved interactively or in chat', async () => {
      const transport = () => new StdioClientTransport({
        command: process.execPath, args: [cli, 'mcp'], cwd: root,
      });
      const client = new Client({ name: 'policy-canvas-test', version: '1.0.0' });
      const approvingClient = new Client({ name: 'policy-canvas-confirmation-test', version: '1.0.0' },
        { capabilities: { elicitation: { form: {} } } });
      await client.connect(transport());
      const args = { projectId: 'acme-web', screenId: 'login' };
      const call = (name, parameters) => client.callTool({ name: 'policy_canvas_' + name, arguments: parameters });
      const approve = parameters => approvingClient.callTool({ name: 'policy_canvas_approve', arguments: parameters });
      const scope = base + '/p/acme-web/api/';
      async function post(endpoint, fields) {
        const snapshot = await (await fetch(scope + 'workspace')).json();
        const response = await fetch(scope + endpoint, {
          method: 'POST', headers: {
            'Content-Type': 'application/json', Origin: base, 'X-Policy-Session': snapshot.requestKey,
          },
          body: JSON.stringify({ frameId: args.screenId, revision: snapshot.state.revision, ...fields }),
        });
        return { status: response.status, data: await response.json() };
      }
      try {
        const tools = (await client.listTools()).tools;
        const modelTools = tools.filter(tool => !tool._meta?.ui?.visibility?.includes('app') ||
          tool._meta.ui.visibility.includes('model'));
        assert.equal(modelTools.length, 8);
        assert.deepEqual(modelTools.filter(tool => !tool.annotations.readOnlyHint).map(tool => tool.name).sort(),
          ['policy_canvas_approve', 'policy_canvas_attach_development_evidence', 'policy_canvas_complete_development_request',
            'policy_canvas_confirm_development_request']);
        const approvalCard = tools.find(tool => tool.name === 'policy_canvas_confirm_development_request')._meta?.ui?.resourceUri;
        if (approvalCard) {
          const saveDecision = tools.find(tool => tool.name === 'policy_canvas_save_development_decision');
          assert.deepEqual(saveDecision._meta.ui.visibility, ['app']);
          assert.equal(saveDecision._meta.ui.resourceUri, approvalCard);
          const invalid = await call('save_development_decision', { token: '0'.repeat(64), decision: 'approved' });
          assert.equal(invalid.isError, true);
        }
        assert.deepEqual((await call('find_screens', { projectId: args.projectId })).structuredContent.screens.map(item => item.id),
          ['login', 'home', 'tokens']);
        assert.equal((await call('review', { ...args, screenId: 'unknown' })).isError, true);
        assert.equal((await call('review', args)).structuredContent.review, null);
        const input = { title: '검수 시범', scenario: '검수 화면을 연다', given: '기존 프로젝트가 있다',
          when: '검수 링크를 연다', then: '프로젝트 설정 화면을 표시한다' };
        assert.equal((await post('draft', { input })).status, 200);
        const pending = (await call('review', args)).structuredContent;
        assert.equal(pending.review.status, 'pending');
        const { source, digest } = pending.review;
        assert.equal((await post('development-request-preview', { digest })).status, 409);
        assert.equal((await post('development-request-send', { digest, version: digest })).status, 409);
        assert.equal(new URL(pending.reviewUrl).searchParams.get('draft'), digest);
        const approvalArgs = { ...args, digest };
        assert.equal((await call('review_status', approvalArgs)).structuredContent.approved, false);
        const withoutForm = await call('approve', approvalArgs);
        const unsupported = withoutForm.structuredContent;
        assert.equal(unsupported.approved, false);
        assert.equal(unsupported.reviewUrl, pending.reviewUrl);
        assert.match(unsupported.confirmation, /캔버스에서 정책을 열어 승인해 주세요/);
        assert.match(unsupported.confirmation, /explicit-user-approval/);
        assert.ok(withoutForm.content[0].text.includes(source));
        assert.equal((await post('approve', { digest })).status, 409);

        let confirmationCount = 0;
        let decision = { action: 'decline' };
        let expectedReview = pending.review;
        let reviseDuringConfirmation = false;
        const confirmPolicy = async ({ params }) => {
          confirmationCount++;
          assert.equal(params.mode, 'form');
          assert.ok(params.message.includes(expectedReview.source));
          assert.ok(params.message.includes(expectedReview.digest));
          if (reviseDuringConfirmation) {
            assert.equal((await post('draft', { input: { ...input, then: '새 초안에서 프로젝트 권한을 표시한다' } })).status, 200);
          }
          return decision;
        };
        approvingClient.setRequestHandler(ElicitRequestSchema, confirmPolicy);
        await approvingClient.connect(transport());
        for (decision of [{ action: 'decline' }, { action: 'cancel' }, { action: 'accept', content: { approve: false } }]) {
          assert.equal((await approve(approvalArgs)).structuredContent.status, 'pending');
        }
        assert.equal(confirmationCount, 3);
        assert.equal((await call('review_status', approvalArgs)).structuredContent.approved, false);
        const inspection = await post('inspect-draft', { digest });
        assert.equal(inspection.data.source, source);
        decision = { action: 'accept', content: { approve: true } };
        const recorded = (await approve(approvalArgs)).structuredContent;
        assert.equal(recorded.approved, true);
        assert.ok(recorded.approvedAt);
        assert.equal((await approve(approvalArgs)).structuredContent.approvedAt, recorded.approvedAt);
        assert.equal(confirmationCount, 4);
        assert.equal((await call('review_status', approvalArgs)).structuredContent.approved, true);
        const inbox = { projectId: args.projectId };
        assert.deepEqual((await call('development_requests', inbox)).structuredContent.requests, []);
        const preview = await post('development-request-preview', { digest });
        assert.equal(preview.status, 200);
        assert.equal(preview.data.brief.gherkin, source);
        assert.equal(preview.data.brief.build.commit, COMMIT);
        assert.equal(preview.data.request, null);
        assert.deepEqual((await call('development_requests', inbox)).structuredContent.requests, []);
        const fields = { digest, version: preview.data.version };
        assert.equal((await post('development-request-send', { ...fields, version: digest })).status, 409);
        const deliveries = await Promise.all([post('development-request-send', fields), post('development-request-send', fields)]);
        assert.deepEqual(deliveries.map(item => item.status).sort(), [200, 201]);
        const { request: delivered } = deliveries[0].data;
        assert.deepEqual(deliveries[1].data.request, delivered);
        assert.deepEqual((await post('development-request-preview', { digest })).data.request, delivered);
        const outbox = async () => (await (await fetch(scope + 'development-outbox')).json()).requests;
        assert.deepEqual((await outbox()).map(({ id, status }) => [id, status]), [[delivered.id, 'sent']]);
        assert.equal((await post('development-request-decision', { requestId: delivered.id, action: 'approved' })).status, 403);
        assert.deepEqual((await call('development_requests', inbox)).structuredContent.requests, [delivered]);
        const openBrief = () => call('development_requests', { ...inbox, requestId: delivered.id });
        const developmentArgs = { ...inbox, requestId: delivered.id };
        assert.equal((await openBrief()).isError, true);
        const opened = await call('confirm_development_request', developmentArgs);
        assert.equal(opened.structuredContent.status, 'awaiting');
        assert.equal(new URL(opened.structuredContent.approvalUrl).searchParams.get('developmentApproval'), delivered.id);
        let developerChoice = { action: 'cancel' };
        approvingClient.setRequestHandler(ElicitRequestSchema, ({ params }) => {
          assert.match(params.message, /이 개발지시서의 구현을 승인하시겠습니까/);
          assert.ok(params.message.includes(delivered.id));
          assert.ok(params.message.includes(source));
          return developerChoice;
        });
        const confirmDevelopment = () => approvingClient.callTool({ name: 'policy_canvas_confirm_development_request', arguments: developmentArgs });
        assert.equal((await confirmDevelopment()).structuredContent.status, 'awaiting');
        assert.equal((await openBrief()).isError, true);
        developerChoice = { action: 'accept', content: { approve: true } };
        assert.equal((await confirmDevelopment()).structuredContent.status, 'approved');
        approvingClient.setRequestHandler(ElicitRequestSchema, confirmPolicy);
        const received = await openBrief();
        assert.deepEqual(received.structuredContent, { request: delivered, brief: preview.data.brief, approvalStatus: 'approved' });
        assert.ok(received.content[0].text.includes(source));
        const targets = registerVerification(root, source, input.scenario);
        assert.deepEqual((await openBrief()).structuredContent.verificationTargets, targets);
        const ordinaryRead = await (await fetch(scope + 'development-requests?id=' + delivered.id)).json();
        assert.deepEqual(ordinaryRead.verificationTargets, targets);
        assert.equal(ordinaryRead.brief.digest, digest, 'targets stay outside the hashed brief');
        assert.equal((await call('development_requests', { projectId: 'missing', requestId: delivered.id })).isError, true);
        assert.equal((await call('development_requests', { ...inbox, requestId: 'dev-' + '0'.repeat(32) })).isError, true);

        const evidenceTarget = { ...inbox, requestId: delivered.id };
        writeFileSync(join(root, 'review.html'), '<!doctype html><h1>검수 완료</h1>');
        const attached = await call('attach_development_evidence', { ...evidenceTarget, filePath: 'review.html' });
        assert.equal(attached.isError, undefined);
        const [evidence] = attached.structuredContent.files;
        assert.equal(evidence.name, 'review.html');
        const report = await fetch(evidence.url);
        assert.equal(report.status, 200);
        assert.match(report.headers.get('content-security-policy'), /sandbox/);
        assert.match(await report.text(), /검수 완료/);
        assert.deepEqual((await openBrief()).structuredContent.request.evidence, [evidence]);
        const cliInbox = run(root, ['development-requests', '--project', inbox.projectId, '--request', delivered.id]);
        assert.equal(cliInbox.status, 0, cliInbox.stderr);
        assert.deepEqual(JSON.parse(cliInbox.stdout).request.evidence, [evidence]);
        const duplicate = run(root, ['attach-evidence', '--project', inbox.projectId, '--request', delivered.id, '--file', 'review.html']);
        assert.equal(duplicate.status, 0, duplicate.stderr);
        assert.deepEqual(JSON.parse(duplicate.stdout).files, [evidence]);
        assert.equal((await call('complete_development_request', evidenceTarget)).isError, true);


        assert.equal((await post('draft', { input: { ...input, then: '설정과 현재 언어를 표시한다' } })).status, 200);
        assert.deepEqual((await outbox()).map(({ id, status }) => [id, status]), [[delivered.id, 'stale']]);
        assert.deepEqual((await call('development_requests', inbox)).structuredContent.requests, []);
        assert.equal((await openBrief()).isError, true);
        assert.equal((await post('development-request-send', fields)).status, 409);
        assert.equal((await call('review_status', approvalArgs)).structuredContent.status, 'changed');
        assert.equal((await approve(approvalArgs)).structuredContent.status, 'changed');
        const authorization = 'explicit-user-approval';
        assert.equal((await call('approve', { ...approvalArgs, authorization })).structuredContent.status, 'changed');
        assert.equal(confirmationCount, 4);
        assert.equal((await call('review', args)).structuredContent.previousApproval.digest, digest);
        assert.equal((await post('approve', { digest, inspection: inspection.data.inspection })).status, 409);

        expectedReview = (await call('review', args)).structuredContent.review;
        reviseDuringConfirmation = true;
        const changed = (await approve({ ...args, digest: expectedReview.digest })).structuredContent;
        assert.equal(changed.status, 'changed');
        assert.equal(changed.approved, false);
        assert.notEqual(changed.currentDigest, expectedReview.digest);
        assert.equal(confirmationCount, 5);
        assert.equal((await call('review_status', { ...args, digest: changed.currentDigest })).structuredContent.status, 'pending');
        expectedReview = (await call('review', args)).structuredContent.review;
        assert.equal(expectedReview.digest, changed.currentDigest);
        const reviewedTarget = { ...args, digest: expectedReview.digest };
        reviseDuringConfirmation = false;
        decision = { action: 'decline' };
        const declined = await approve(reviewedTarget);
        assert.equal(declined.structuredContent.status, 'pending');
        assert.ok(declined.content[0].text.includes(expectedReview.source));
        assert.equal((await call('approve', { ...reviewedTarget, authorization: 'inferred' })).isError, true);
        assert.equal((await call('review_status', reviewedTarget)).structuredContent.approved, false);

        const fromChat = (await call('approve', { ...reviewedTarget, authorization })).structuredContent;
        const status = (await call('review_status', reviewedTarget)).structuredContent;
        assert.equal(fromChat.approved, true);
        assert.equal(status.approved, true);
        assert.equal(status.currentDigest, reviewedTarget.digest);
        assert.equal(status.approvedAt, fromChat.approvedAt);
        assert.equal((await approve({ ...reviewedTarget, authorization })).structuredContent.approvedAt, fromChat.approvedAt);
        assert.equal(confirmationCount, 6);
      } finally {
        await approvingClient.close();
        await client.close();
      }
    });
  } finally {
    dev.kill('SIGTERM');
    await exit;
  }
});

test('restarting without Codex cannot replace a declined development request for the same brief', async t => {
  const { root } = fixture();
  t.after(clean(root));
  const probe = createServer();
  await once(probe.listen(0, '127.0.0.1'), 'listening');
  const { port } = probe.address();
  await new Promise(resolveClose => probe.close(resolveClose));
  assert.equal(run(root, ['onboard', '--manifest', 'manifest.json']).status, 0);
  const configPath = join(root, '.policy-canvas/config.json');
  const config = JSON.parse(readFileSync(configPath, 'utf8'));
  writeFileSync(configPath, JSON.stringify({ ...config, port }));
  writeFileSync(join(root, 'codex'), '#!/bin/sh\ncase "$1" in\n --version) printf "codex-cli 999.0.0\\n" ;;\n queue) printf "%s\\n" "--thread --message" ;;\nesac\n', { mode: 0o700 });
  const origin = 'http://127.0.0.1:' + port;
  const api = origin + '/p/acme-web/api/';
  const get = endpoint => fetch(api + endpoint);
  async function post(endpoint, fields, authorization) {
    const { requestKey, state } = await (await get('workspace')).json();
    return fetch(api + endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin, 'X-Policy-Session': requestKey,
        ...(authorization && { Authorization: authorization }) },
      body: JSON.stringify({ frameId: 'login', revision: state.revision, ...fields }),
    });
  }
  async function setRepository(value) {
    const settingsUrl = origin + '/api/projects/acme-web/settings';
    const { requestKey, revision } = await (await fetch(settingsUrl)).json();
    const response = await fetch(settingsUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin, 'X-Policy-Session': requestKey },
      body: JSON.stringify({ revision, field: 'repository', value }),
    });
    assert.equal(response.status, 200);
  }
  async function withDev(args, check) {
    const env = { ...process.env, PATH: root + delimiter + process.env.PATH };
    const dev = spawn(process.execPath, [cli, 'dev', ...args], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
    const exit = once(dev, 'exit');
    try {
      await Promise.race([once(dev.stdout, 'data'), exit.then(() => { throw new Error('dev exited'); })]);
      await check();
    } finally {
      dev.kill('SIGTERM');
      await exit;
    }
  }
  let digest, requestId;
  await withDev(['--codex-thread', CODEX_THREAD], async () => {
    await setRepository('team/original');
    const input = { title: '검수 시범', scenario: '검수 화면을 연다', given: '기존 프로젝트가 있다',
      when: '검수 링크를 연다', then: '프로젝트 설정 화면을 표시한다' };
    const draft = await (await post('draft', { input })).json();
    digest = draft.screens.login.draft.digest;
    const { inspection } = await (await post('inspect-draft', { digest })).json();
    assert.equal((await post('approve', { digest, inspection })).status, 200);
    const { version } = await (await post('development-request-preview', { digest })).json();
    const { request } = await (await post('development-request-send', { digest, version })).json();
    requestId = request.id;
    const key = readFileSync(join(root, '.policy-canvas/state/codex-handoff.key'), 'utf8');
    const auth = 'Bearer ' + key;
    const handoffToken = handoffTokenFor(key, requestId, version);
    registerVerification(root, draft.screens.login.draft.source, input.scenario);
    const opened = await post('development-request-decision', { requestId, action: 'open', handoffToken }, auth);
    assert.equal(opened.status, 200);
    assert.equal((await opened.json()).verificationTargets, undefined);
    assert.equal((await get('development-requests?id=' + requestId)).status, 409);
    const declined = await post('development-request-decision', { requestId, version, action: 'declined', handoffToken }, auth);
    assert.equal(declined.status, 200);
    assert.equal((await declined.json()).verificationTargets, undefined);
  });
  await withDev([], async () => {
    const { version, request } = await (await post('development-request-preview', { digest })).json();
    assert.equal(request.id, requestId);
    const response = await post('development-request-send', { digest, version });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).request.id, requestId);
    assert.equal((await get('development-requests?id=' + requestId)).status, 409);
    const sharedModules = ['development-request-message', 'attachment-rules', 'composer-edit', 'review-bridge-import', 'review-prototype'];
    for (const name of sharedModules) {
      const served = await fetch(origin + '/' + name + '.mjs');
      assert.equal(served.status, 200, name);
      assert.match(served.headers.get('content-type') ?? '', /^text\/javascript\b/, name);
      const compiled = readFileSync(new URL('../packages/contracts/dist/' + name + '.mjs', import.meta.url));
      assert.deepEqual(Buffer.from(await served.arrayBuffer()), compiled, name);
    }
    const { requests } = await (await get('development-outbox')).json();
    assert.deepEqual(requests.map(item => [item.id, item.status]), [[requestId, 'declined']]);

    await setRepository('team/alternate');
    const alternate = await (await post('development-request-preview', { digest })).json();
    const alternateSend = await post('development-request-send', { digest, version: alternate.version });
    assert.equal(alternateSend.status, 201);
    const alternateId = (await alternateSend.json()).request.id;
    assert.notEqual(alternateId, requestId);
    await setRepository('team/original');
    const returnToOriginal = await (await post('development-request-preview', { digest })).json();
    const restored = await post('development-request-send', { digest, version: returnToOriginal.version });
    assert.equal(restored.status, 200);
    assert.equal((await restored.json()).request.id, requestId);
    assert.equal((await get('development-requests?id=' + requestId)).status, 409);
    const restoredOutbox = (await (await get('development-outbox')).json()).requests;
    assert.equal(restoredOutbox.length, 2);
    assert.equal(restoredOutbox.find(item => item.id === requestId).status, 'declined');
    assert.equal(restoredOutbox.find(item => item.id === alternateId).current, false);
  });
});

test('a connected request exposes verification targets only after the developer approves it', async t => {
  const { root } = fixture();
  t.after(clean(root));
  const probe = createServer();
  await once(probe.listen(0, '127.0.0.1'), 'listening');
  const { port } = probe.address();
  await new Promise(resolveClose => probe.close(resolveClose));
  assert.equal(run(root, ['onboard', '--manifest', 'manifest.json']).status, 0);
  const configPath = join(root, '.policy-canvas/config.json');
  writeFileSync(configPath, JSON.stringify({ ...JSON.parse(readFileSync(configPath, 'utf8')), port }));
  writeFileSync(join(root, 'codex'), '#!/bin/sh\ncase "$1" in\n --version) printf "codex-cli 999.0.0\\n" ;;\n queue) printf "%s\\n" "--thread --message" ;;\nesac\n', { mode: 0o700 });
  const origin = 'http://127.0.0.1:' + port;
  const api = origin + '/p/acme-web/api/';
  const env = { ...process.env, PATH: root + delimiter + process.env.PATH };
  const dev = spawn(process.execPath, [cli, 'dev', '--codex-thread', CODEX_THREAD],
    { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const exit = once(dev, 'exit');
  try {
    await Promise.race([once(dev.stdout, 'data'), exit.then(() => { throw new Error('dev exited'); })]);
    async function post(endpoint, fields, authorization) {
      const { requestKey, state } = await (await fetch(api + 'workspace')).json();
      return fetch(api + endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin,
        'X-Policy-Session': requestKey, ...(authorization && { Authorization: authorization }) },
      body: JSON.stringify({ frameId: 'login', revision: state.revision, ...fields }) });
    }
    const input = { title: '검수 시범', scenario: '검수 화면을 연다', given: '기존 프로젝트가 있다',
      when: '검수 링크를 연다', then: '프로젝트 설정 화면을 표시한다' };
    const { source, digest } = (await (await post('draft', { input })).json()).screens.login.draft;
    const { inspection } = await (await post('inspect-draft', { digest })).json();
    assert.equal((await post('approve', { digest, inspection })).status, 200);
    const targets = registerVerification(root, source, input.scenario);
    const { version } = await (await post('development-request-preview', { digest })).json();
    const { request } = await (await post('development-request-send', { digest, version })).json();
    const key = readFileSync(join(root, '.policy-canvas/state/codex-handoff.key'), 'utf8');
    const auth = 'Bearer ' + key;
    const handoffToken = handoffTokenFor(key, request.id, version);
    const exact = api + 'development-requests?id=' + request.id;
    assert.equal((await fetch(exact)).status, 409);
    const differentThread = handoffTokenFor(key, request.id, version, '00000000-0000-0000-0000-000000000001');
    assert.equal((await post('development-request-decision', { requestId: request.id, action: 'open', handoffToken: differentThread }, auth)).status, 403);
    const opened = await post('development-request-decision', { requestId: request.id, action: 'open', handoffToken }, auth);
    assert.equal(opened.status, 200);
    assert.equal((await opened.json()).verificationTargets, undefined);
    assert.equal((await fetch(exact)).status, 409);
    const approved = await post('development-request-decision', { requestId: request.id, version, action: 'approved', handoffToken }, auth);
    assert.equal(approved.status, 200);
    const data = await approved.json();
    assert.deepEqual(data.verificationTargets, targets);
    assert.equal(data.request.codexContinuationPending, false);
    const read = await (await fetch(exact)).json();
    assert.deepEqual(read.verificationTargets, targets);
    assert.equal(read.brief.digest, digest);

    const updatedSource = (await (await post('draft', { input: { ...input, then: '프로젝트 설정 화면과 저장 버튼을 표시한다' } })).json()).screens.login.draft;
    const next = (await (await post('inspect-draft', { digest: updatedSource.digest })).json()).inspection;
    assert.equal((await post('approve', { digest: updatedSource.digest, inspection: next })).status, 200);
    const newer = await (await post('development-request-preview', { digest: updatedSource.digest })).json();
    const sent = await (await post('development-request-send', { digest: updatedSource.digest, version: newer.version })).json();
    const nextToken = handoffTokenFor(key, sent.request.id, newer.version);
    assert.equal((await post('development-request-decision', { requestId: sent.request.id, action: 'open', handoffToken: nextToken }, auth)).status, 200);
    const card = await post('development-request-decision', { requestId: sent.request.id, version: newer.version,
      action: 'approved', resumeCodex: true, handoffToken: nextToken }, auth);
    assert.equal((await card.json()).request.codexContinuationPending, true);
  } finally {
    dev.kill('SIGTERM');
    await exit;
  }
});

test('a saved screen change can notify the configured Codex thread once after reconnecting', async t => {
  const { root } = fixture();
  t.after(clean(root));
  const probe = createServer();
  await once(probe.listen(0, '127.0.0.1'), 'listening');
  const { port } = probe.address();
  await new Promise(resolveClose => probe.close(resolveClose));
  assert.equal(run(root, ['onboard', '--manifest', 'manifest.json']).status, 0);
  const configPath = join(root, '.policy-canvas/config.json');
  const config = { ...JSON.parse(readFileSync(configPath, 'utf8')), port };
  writeFileSync(configPath, JSON.stringify(config));
  const target = '01234567-0123-0123-0123-0123456789ab';
  const queueLog = join(root, 'queue.log');
  writeFileSync(join(root, 'codex'), `#!/bin/sh
case "$1" in
  --version) printf "codex-cli 999.0.0\\n" ;;
  queue)
    if [ "$2" = "--help" ]; then printf "%s\\n" "--thread --message --resume"; exit 0; fi
    printf '%s\\n' "$@" >> "$PC_TEST_QUEUE_LOG"
    ;;
esac
`, { mode: 0o700 });
  const origin = 'http://127.0.0.1:' + port;
  const api = origin + '/p/acme-web/api/';
  const outbox = async () => (await fetch(api + 'development-outbox')).json();
  async function post(endpoint, fields) {
    const { requestKey, state } = await (await fetch(api + 'workspace')).json();
    return fetch(api + endpoint, { method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin, 'X-Policy-Session': requestKey },
      body: JSON.stringify({ frameId: 'login', revision: state.revision, ...fields }) });
  }
  async function withDev(check) {
    const env = { ...process.env, PATH: root + delimiter + process.env.PATH, PC_TEST_QUEUE_LOG: queueLog };
    const dev = spawn(process.execPath, [cli, 'dev'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
    const exit = once(dev, 'exit');
    try {
      await Promise.race([once(dev.stdout, 'data'), exit.then(() => { throw new Error('dev exited'); })]);
      await check();
    } finally {
      dev.kill('SIGTERM');
      await exit;
    }
  }
  let original;
  await withDev(async () => {
    const review = await (await post('screen-change-preview', { operation: '/api/delete-screen' })).json();
    assert.equal((await post('delete-screen', { reviewVersion: review.version })).status, 200);
    const draft = (await outbox()).requests[0];
    const sent = await post('screen-change-request-send', { requestId: draft.id, version: draft.version });
    assert.equal(sent.status, 200);
    original = (await sent.json()).request;
    assert.equal(original.status, 'sent');
    assert.equal(original.canNotifyCodex, false);
    assert.equal(original.canReviewApproval, true);
    assert.equal((await fetch(api + 'development-requests?id=' + original.id)).status, 409);
    const url = api + 'manual-development-approval-link';
    const unauthorized = await fetch(url, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ requestId: original.id }) });
    assert.equal(unauthorized.status, 403);
    const { approvalUrl } = await (await post('manual-development-approval-link', { requestId: original.id })).json();
    assert.equal(new URL(approvalUrl).searchParams.get('developmentApproval'), original.id);
    original.manualToken = new URLSearchParams(new URL(approvalUrl).hash.slice(1)).get('token');
    assert.equal(existsSync(queueLog), false);
  });
  writeFileSync(configPath, JSON.stringify({ ...config, codexThread: target }));
  await withDev(async () => {
    const connected = await outbox();
    assert.equal(connected.codexEnabled, true);
    assert.equal(connected.requests[0].canNotifyCodex, true);
    assert.equal(existsSync(queueLog), false);
    const fields = { requestId: original.id, version: original.version, notifyCodex: true };
    const response = await post('screen-change-request-send', fields);
    assert.equal(response.status, 200);
    const { request } = await response.json();
    assert.equal(request.id, original.id);
    assert.equal(request.version, original.version);
    assert.equal(request.sentAt, original.sentAt);
    assert.equal(request.codexNotificationPending, true);
    assert.equal(request.canReviewApproval, false);
    assert.equal((await post('manual-development-approval-link', { requestId: request.id })).status, 409);
    assert.equal((await post('browser-development-decision', { requestId: request.id, action: 'open', token: original.manualToken })).status, 403);
    assert.equal((await fetch(api + 'development-requests?id=' + request.id)).status, 409);
    for (let attempt = 0; attempt < 50 && (await outbox()).requests[0].status !== 'queued'; attempt++) {
      await new Promise(resolveWait => setTimeout(resolveWait, 100));
    }
    const queued = (await outbox()).requests;
    assert.equal(queued.length, 1);
    assert.equal(queued[0].status, 'queued');
    assert.equal(queued[0].canNotifyCodex, false);
    const args = readFileSync(queueLog, 'utf8').trim().split('\n');
    assert.deepEqual(args.slice(0, 5), ['queue', '--resume', '--thread', target, '--message']);
    assert.ok(args[5].includes(origin + '/p/acme-web/?inbox=' + original.id));
    assert.ok(args[5].includes('policy_canvas_confirm_development_request'));
    assert.equal((await post('screen-change-request-send', fields)).status, 200);
    assert.equal((await outbox()).requests[0].status, 'queued');
    assert.equal(readFileSync(queueLog, 'utf8').trim().split('\n').length, 6);

    const approval = new URL(args[5].match(/http:\/\/\S+\?developmentApproval=\S+/)[0]);
    assert.equal(approval.origin, origin);
    assert.equal(approval.searchParams.get('developmentApproval'), request.id);
    const token = new URLSearchParams(approval.hash.slice(1)).get('token');
    assert.match(token, /^[a-f0-9]{64}$/);
    assert.ok(args[5].includes('open_in_codex'));
    const page = await fetch(approval);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<dialog id="development-approval"/);
    const decide = (action, patch) => post('browser-development-decision', { requestId: request.id, token, action, ...patch });
    assert.equal((await decide('open', { token: '0'.repeat(64) })).status, 403);
    assert.equal((await decide('approved', { version: request.version })).status, 409);
    const { request: awaiting, brief, version } = await (await decide('open')).json();
    assert.equal(awaiting.status, 'awaiting');
    assert.equal(brief.screen.id, 'login');
    assert.equal(version, request.version);
    assert.equal((await fetch(api + 'development-requests?id=' + request.id)).status, 409);
    assert.equal((await decide('approved', { version: '0'.repeat(64) })).status, 409);
    const { request: approved } = await (await decide('approved', { version })).json();
    assert.equal(approved.status, 'approved');
    assert.equal(approved.codexContinuationPending, true);
    assert.equal((await decide('approved', { version })).status, 200);
    assert.equal((await decide('declined', { version })).status, 409);
    assert.equal((await fetch(api + 'development-requests?id=' + request.id)).status, 200);

    for (let attempt = 0; attempt < 50 && (await outbox()).requests[0].codexContinuationPending; attempt++) {
      await new Promise(resolveWait => setTimeout(resolveWait, 100));
    }
    assert.equal((await outbox()).requests[0].codexContinuationPending, false);
    const notifications = readFileSync(queueLog, 'utf8').trim().split('\nqueue\n');
    assert.equal(notifications.length, 2);
    const [resume, threadFlag, destination, messageFlag, ...message] = notifications[1].split('\n');
    assert.deepEqual([resume, threadFlag, destination, messageFlag], ['--resume', '--thread', target, '--message']);
    assert.match(message.join('\n'), /개발을 승인했습니다/);
    assert.ok(message.join('\n').includes(version));
    assert.ok(message.join('\n').includes(request.id));
    assert.doesNotMatch(message.join('\n'), /token=|developmentApproval/);
    const received = run(root, ['development-requests', '--url', origin, '--project', 'acme-web', '--request', request.id]);
    assert.equal(received.status, 0, received.stderr);
    const briefFromCli = JSON.parse(received.stdout);
    assert.equal(briefFromCli.request.status, 'approved');
    assert.equal(briefFromCli.version, version);
  });
});

test('unopened policy requests can switch to manual approval after the Codex recipient changes or is disabled', async t => {
  const { root } = fixture();
  t.after(clean(root));
  assert.equal(run(root, ['onboard', '--manifest', 'manifest.json']).status, 0);
  const probe = createServer();
  await once(probe.listen(0, '127.0.0.1'), 'listening');
  const { port } = probe.address();
  await new Promise(done => probe.close(done));
  const configPath = join(root, '.policy-canvas/config.json');
  writeFileSync(configPath, JSON.stringify({ ...JSON.parse(readFileSync(configPath, 'utf8')), port }));
  writeFileSync(join(root, 'codex'), '#!/bin/sh\ncase "$1:$2" in\n --version:) printf "codex-cli 999.0.0\\n" ;;\n queue:--help) printf "%s\\n" "--thread --message" ;;\n *) exit 1 ;;\nesac\n',
    { mode: 0o700 });
  const env = { ...process.env, PATH: root + delimiter + process.env.PATH };
  const origin = 'http://127.0.0.1:' + port;
  const api = origin + '/p/acme-web/api/';
  const workspace = () => fetch(api + 'workspace').then(res => res.json());
  const outbox = () => fetch(api + 'development-outbox').then(res => res.json());
  async function post(route, fields, authorization) {
    const { requestKey, state } = await workspace();
    return fetch(api + route, { method: 'POST',
      headers: { Origin: origin, 'X-Policy-Session': requestKey, 'Content-Type': 'application/json',
        ...(authorization && { Authorization: authorization }) },
      body: JSON.stringify({ revision: state.revision, ...fields }),
    });
  }
  async function withThread(thread, verify) {
    const dev = spawn(process.execPath, [cli, 'dev', '--codex-thread', thread], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
    const exited = once(dev, 'exit');
    try {
      await Promise.race([once(dev.stdout, 'data'), exited.then(() => { throw new Error('dev exited'); })]);
      await verify();
    } finally {
      dev.kill('SIGTERM');
      await exited;
    }
  }
  async function makeRequest(frameId) {
    const input = { title: frameId + ' 정책', scenario: '화면을 확인한다', given: '프로젝트가 있다',
      when: '화면을 연다', then: '저장 버튼을 보여준다' };
    const draft = await post('draft', { frameId, input });
    assert.equal(draft.status, 200, await draft.clone().text());
    const { digest } = (await draft.json()).screens[frameId].draft;
    const { inspection } = await (await post('inspect-draft', { frameId, digest })).json();
    assert.equal((await post('approve', { frameId, digest, inspection })).status, 200);
    const { version } = await (await post('development-request-preview', { frameId, digest })).json();
    const delivery = await post('development-request-send', { frameId, digest, version });
    assert.equal(delivery.status, 201);
    const { request } = await delivery.json();
    return { requestId: request.id, version };
  }
  let key;
  const requests = [];
  await withThread(CODEX_THREAD, async () => {
    key = readFileSync(join(root, '.policy-canvas/state/codex-handoff.key'), 'utf8');
    for (const frameId of ['login', 'home', 'tokens']) requests.push(await makeRequest(frameId));
    const opened = requests[2];
    assert.equal((await post('development-request-decision', { ...opened, action: 'open',
      handoffToken: handoffTokenFor(key, opened.requestId, opened.version) }, 'Bearer ' + key)).status, 200);
  });
  const restartModes = ['00000000-0000-0000-0000-000000000001', 'off'];
  for (const [index, thread] of restartModes.entries()) {
    await withThread(thread, async () => {
      const target = requests[index];
      const entries = (await outbox()).requests;
      const entry = entries.find(row => row.id === target.requestId);
      assert.equal(entry.codexNotificationPending, false);
      assert.equal(entry.canSwitchToManualApproval, true);
      assert.equal(entries.find(row => row.id === requests[2].requestId).canSwitchToManualApproval, false);
      assert.equal((await post('manual-development-approval-link', { ...requests[2], switchToManual: true })).status, 409);
      assert.equal((await post('manual-development-approval-link', { ...target, version: '0'.repeat(64), switchToManual: true })).status, 409);
      const switched = await post('manual-development-approval-link', { ...target, switchToManual: true });
      assert.equal(switched.status, 200);
      const { approvalUrl } = await switched.json();
      const token = new URLSearchParams(new URL(approvalUrl).hash.slice(1)).get('token');
      const oldToken = handoffTokenFor(key, target.requestId, target.version);
      assert.equal((await post('browser-development-decision', { ...target, token: oldToken, action: 'open' })).status, 403);
      assert.equal((await post('development-request-decision', { ...target, handoffToken: oldToken, action: 'open' }, 'Bearer ' + key)).status, 403);
      assert.equal((await post('browser-development-decision', { ...target, token, action: 'open' })).status, 200);
      const read = () => fetch(api + 'development-requests?id=' + target.requestId);
      assert.equal((await read()).status, 409);
      const approved = await post('browser-development-decision', { ...target, token, action: 'approved' });
      assert.equal(approved.status, 200);
      assert.equal((await approved.json()).request.codexContinuationPending, false);
      assert.equal((await read()).status, 200);
    });
  }
});
