import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askFirstGuidance, gherkinWritingGuidance, omitUnresolvedGuidance } from '../lib/gherkin-writing-guidance.mjs';
import { buildPrompt, hash } from '../lib/policy.mjs';
import { screenAuthoringInstructions } from '../lib/screen-authoring.mjs';
import { workflowPrompt } from '../lib/conversation-workflow.mjs';
import { developmentRequestMessage } from '../public/development-request-message.mjs';
import { verificationTargets } from '../lib/policy-implementation.mjs';

test('all three AI authoring paths carry the shared Gherkin guidance and keep their own contracts', () => {
  const frame = { title: 'Home', surface: 'web', device: 'desktop', notes: '' };
  const prompts = {
    pilot: buildPrompt([], 'chat', null, frame),
    document: buildPrompt([], 'chat', null, frame, true),
    screen: screenAuthoringInstructions,
    workflow: workflowPrompt('policy', [], {}),
  };
  for (const [path, prompt] of Object.entries(prompts)) {
    for (const line of gherkinWritingGuidance) assert.ok(prompt.includes(line), path + ' is missing shared guidance');
  }
  for (const path of ['pilot', 'document', 'screen']) assert.ok(prompts[path].includes(askFirstGuidance), path);
  assert.ok(prompts.workflow.includes(omitUnresolvedGuidance));
  assert.ok(!prompts.workflow.includes(askFirstGuidance), 'the closed workflow output has no question field');
  assert.match(prompts.pilot, /send-and-complete/);
  assert.match(prompts.document, /readyToDraft/);
  assert.match(prompts.screen, /screen\.policy/);
  assert.match(prompts.workflow, /2개 이상 6개 이하/);
  assert.match(prompts.workflow, /두 필수 사례 외의 규칙에 적용/);
  assert.ok(!workflowPrompt('screen', [], {}).includes(gherkinWritingGuidance[0]));
});

test('copied and automatic development messages share one text and keep the approval semantics', () => {
  const ids = { projectId: 'demo', requestId: 'dev-' + 'a'.repeat(32) };
  const connected = developmentRequestMessage({ ...ids, connected: true });
  const notice = developmentRequestMessage({ ...ids, connected: true, notice: true });
  const ordinary = developmentRequestMessage({ ...ids, connected: false });
  assert.ok(notice.endsWith(connected) && notice.length > connected.length);
  for (const message of [connected, ordinary]) {
    assert.match(message, /Receive a development brief/);
    assert.match(message, /Handoff and CI/);
    assert.match(message, /통과, 실패, 미실행/);
    assert.match(message, /다시 검토를 요청/);
    assert.match(message, /반려되었거나 이전 버전/);
    assert.ok(message.includes(ids.requestId));
  }
  assert.match(connected, /policy_canvas_confirm_development_request/);
  assert.match(connected, /status=approved/);
  assert.match(connected, /승인이 보류 중/);
  assert.doesNotMatch(ordinary, /보류/);
  assert.doesNotMatch(connected, /지시를 물어/);
  assert.match(ordinary, /policy_canvas_development_requests/);
  assert.doesNotMatch(ordinary, /policy_canvas_confirm_development_request/);
  assert.match(ordinary, /개발자에게 어떻게 진행할지 지시를 물어보고/);
});

test('browser copy and the Codex queue import the shared message module and the server serves it', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const codex = readFileSync(new URL('../lib/codex.mjs', import.meta.url), 'utf8');
  const project = readFileSync(new URL('../apps/api/src/project.ts', import.meta.url), 'utf8');
  assert.match(app, /from '\.\/development-request-message\.mjs'/);
  assert.match(app, /developmentRequestMessage\(\{ projectId: session\.projectId/);
  assert.match(codex, /developmentRequestMessage\(\{ projectId, requestId, connected: true, notice: true, origin, approvalUrl \}\)/);
  assert.match(project, /\['\/development-request-message\.mjs', \['development-request-message\.mjs', 'text\/javascript'\]\]/);
});

const source = 'Feature: Apply\n\n  Scenario: Empty name shows an error\n    Given the form is open\n    When the name is empty\n    Then an error appears\n';

function fixture(t, { policy = source, script = 'test:apply', registered = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'pc-verification-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const directory of ['policies', 'src', 'test', '.policy-canvas']) mkdirSync(join(root, directory));
  writeFileSync(join(root, 'policies/apply.feature'), policy);
  writeFileSync(join(root, 'src/apply.js'), 'export const apply = true;\n');
  writeFileSync(join(root, 'test/apply.test.mjs'), "import test from 'node:test';\ntest('empty name', () => {});\n");
  writeFileSync(join(root, 'package.json'), JSON.stringify({ scripts: registered ? { 'test:apply': 'node --test' } : {} }));
  writeFileSync(join(root, '.policy-canvas/config.json'), JSON.stringify({ version: 1, removalBindings: {},
    scenarioBindings: { 'policies/apply.feature::Empty name shows an error': script } }));
  writeFileSync(join(root, 'policies/implementations.json'), JSON.stringify({ version: 1, projects: { demo: [{
    policyFile: 'policies/apply.feature', policySha256: hash(source), scenario: 'Empty name shows an error',
    implementation: [{ path: 'src/apply.js', anchor: 'apply', lines: 1, description: 'apply' }],
    checks: [{ path: 'test/apply.test.mjs', test: 'empty name' }] }] } }));
  return root;
}

test('verification targets expose only exact registered checks and a registered npm script', t => {
  const root = fixture(t);
  const expected = [{ policyFile: 'policies/apply.feature', scenario: 'Empty name shows an error',
    checks: [{ path: 'test/apply.test.mjs', test: 'empty name' }], npmScript: 'test:apply' }];
  assert.deepEqual(verificationTargets(root, 'demo', source), expected);
  assert.deepEqual(verificationTargets(root, 'demo', '```gherkin\n' + source + '```\n'), expected);
  assert.equal(JSON.stringify(verificationTargets(root, 'demo', source)).includes(root), false);
});

test('verification targets are omitted when the policy, project, root or script do not match', t => {
  const root = fixture(t);
  assert.deepEqual(verificationTargets(root, 'other', source), []);
  assert.deepEqual(verificationTargets(undefined, 'demo', source), []);
  assert.deepEqual(verificationTargets(root, 'demo', source.replace('error appears', 'a message appears')), []);
  assert.deepEqual(verificationTargets(root, 'demo', 'Feature: Missing\n'), []);
  const stale = fixture(t, { policy: source + '\n  Scenario: Extra\n    Given a\n    When b\n    Then c\n' });
  assert.deepEqual(verificationTargets(stale, 'demo', source), []);
  const unregistered = verificationTargets(fixture(t, { registered: false }), 'demo', source);
  assert.deepEqual(unregistered.map(({ npmScript }) => npmScript), [undefined]);
  assert.ok(unregistered[0].checks);
  const option = verificationTargets(fixture(t, { script: '--help' }), 'demo', source);
  assert.equal(option[0].npmScript, undefined);
});
