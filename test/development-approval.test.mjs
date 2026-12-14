import { once } from 'node:events';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js';

test('an MCP form decline keeps the request pending until an explicit card decision', { timeout: 10000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'policy-canvas-approval-'));
  mkdirSync(join(root, '.policy-canvas', 'state'), { recursive: true });
  const key = 'f'.repeat(64);
  writeFileSync(join(root, '.policy-canvas', 'state', 'codex-handoff.key'), key);
  const digest = 'a'.repeat(64);
  const version = 'b'.repeat(64);
  const project = { id: 'approval-test', name: 'Approval test' };
  const requestId = 'dev-' + '0'.repeat(32);
  const screen = { id: 'home', title: 'Home' };
  const brief = { formatVersion: 1, project, screen, build: { commit: 'a'.repeat(40), artifact: digest },
    title: 'Development brief', gherkin: 'Feature: Approval', digest, sourceSha256: digest,
    approvedAt: '2026-12-09T12:00:00.000Z', repository: null, prototype: {} };
  const calls = [];
  const http = createServer(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    if (req.url !== '/p/approval-test/api/development-request-decision' || req.headers.authorization !== 'Bearer ' + key) {
      res.writeHead(403).end();
      return;
    }
    const fields = JSON.parse(body);
    calls.push(fields);
    const status = fields.action === 'open' ? 'awaiting' : fields.action;
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ version, brief,
      request: { id: requestId, sentAt: brief.approvedAt, digest, title: brief.title, screen, repository: null, status },
    }));
  });
  const client = new Client({ name: 'approval-test', version: '1.0.0' }, { capabilities: { elicitation: { form: {} } } });
  try {
    await once(http.listen(0, '127.0.0.1'), 'listening');
    const origin = 'http://127.0.0.1:' + http.address().port;
    const cli = fileURLToPath(new URL('../scripts/policy-canvas.mjs', import.meta.url));
    client.setRequestHandler(ElicitRequestSchema, () => ({ action: 'decline' }));
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [cli, 'mcp', '--url', origin], cwd: root }));
    const confirm = await client.callTool({ name: 'policy_canvas_confirm_development_request', arguments: { projectId: project.id, requestId } });
    assert.deepEqual(confirm.structuredContent, { status: 'awaiting', requestId });
    assert.deepEqual(calls, [{ action: 'open', requestId }]);

    const token = confirm._meta?.developmentApproval?.token;
    if (token) {
      const { tools } = await client.listTools();
      const approvalTool = tools.find(tool => tool.name === 'policy_canvas_confirm_development_request');
      assert.equal(approvalTool._meta.ui.resourceUri, 'ui://policy-canvas/development-approval.html');
      assert.equal(approvalTool._meta['openai/ui'].preferredModelDisplayMode, 'inline');
      const select = () => client.callTool({ name: 'policy_canvas_save_development_decision', arguments: { token, decision: 'declined' } });
      assert.equal((await select()).structuredContent.status, 'declined');
      assert.deepEqual(calls[1], { action: 'declined', requestId, version });
      assert.equal((await select()).isError, true);
      assert.equal(calls.length, 2);
    }
  } finally {
    await client.close();
    http.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('MCP shows optional verification targets outside the brief and still reads older servers', { timeout: 10000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'policy-canvas-targets-'));
  mkdirSync(join(root, '.policy-canvas', 'state'), { recursive: true });
  const digest = 'a'.repeat(64);
  const project = { id: 'approval-test', name: 'Approval test' };
  const requestId = 'dev-' + '1'.repeat(32);
  const screen = { id: 'home', title: 'Home' };
  const brief = { formatVersion: 1, project, screen, build: { commit: 'a'.repeat(40), artifact: digest },
    title: 'Development brief', gherkin: 'Feature: Targets', digest, sourceSha256: digest,
    approvedAt: '2026-12-09T12:00:00.000Z', repository: null, prototype: {} };
  const request = { id: requestId, sentAt: brief.approvedAt, digest, title: brief.title, screen, repository: null };
  const targets = [{ policyFile: 'policies/apply.feature', scenario: 'Empty name', npmScript: 'test:apply',
    checks: [{ path: 'test/apply.test.mjs', test: 'empty name' }] }];
  let older = false;
  const http = createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ request: { ...request, status: 'approved' },
      brief, version: 'b'.repeat(64), ...(older ? {} : { verificationTargets: targets }) }));
  });
  const client = new Client({ name: 'targets-test', version: '1.0.0' }, { capabilities: {} });
  try {
    await once(http.listen(0, '127.0.0.1'), 'listening');
    const origin = 'http://127.0.0.1:' + http.address().port;
    const cli = fileURLToPath(new URL('../scripts/policy-canvas.mjs', import.meta.url));
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [cli, 'mcp', '--url', origin], cwd: root }));
    const call = () => client.callTool({ name: 'policy_canvas_development_requests', arguments: { projectId: project.id, requestId } });
    const current = await call();
    assert.deepEqual(current.structuredContent.verificationTargets, targets);
    assert.deepEqual(current.structuredContent.brief, brief);
    const text = current.content[0].text;
    assert.match(text, /policies\/apply\.feature::Empty name/);
    assert.match(text, /npm 스크립트 test:apply/);
    assert.match(text, /실행 결과가 아닙니다/);
    older = true;
    const legacy = await call();
    assert.equal(legacy.isError, undefined);
    assert.equal(legacy.structuredContent.verificationTargets, undefined);
    assert.doesNotMatch(legacy.content[0].text, /검증 연결/);
  } finally {
    await client.close();
    http.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('batch requests keep both screens and their instructions through MCP approval and CLI retrieval', { timeout: 10000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'policy-canvas-batch-approval-'));
  const state = join(root, '.policy-canvas', 'state');
  mkdirSync(state, { recursive: true });
  const key = 'f'.repeat(64);
  writeFileSync(join(state, 'codex-handoff.key'), key);
  const digest = 'a'.repeat(64);
  const version = 'b'.repeat(64);
  const project = { id: 'approval-test', name: 'Approval test' };
  const requestId = 'dev-' + '2'.repeat(32);
  const screen = { id: 'recording', title: '회의 녹음', surface: '제품 화면' };
  const other = { id: 'recovery', title: '업로드 복구', device: '웹' };
  const build = { commit: 'c'.repeat(40), artifact: digest };
  const batch = {
    scope: [{ screen, build }, { screen: other, build: { ...build, artifact: 'd'.repeat(64) } }],
    tasks: [
      { frameId: screen.id, instruction: '기기 저장 영수증을 표시한다' },
      { frameId: other.id, instruction: '같은 녹음 ID로 업로드를 재시도한다', contribution: '재녹음 없이 계속한다' },
    ],
    story: { actor: '회의 진행자', goal: '같은 회의의 결과를 확인한다', value: '다시 녹음할 필요가 없다' },
  };
  const brief = { formatVersion: 1, project, screen, build, batch, title: '회의 진행 공통 정책',
    gherkin: 'Feature: Meeting journey', digest, sourceSha256: digest,
    approvedAt: '2026-12-14T12:00:00.000Z', repository: null, prototype: {} };
  const entry = { id: requestId, sentAt: brief.approvedAt, digest, title: brief.title, screen, repository: null };
  const calls = [];
  const detailPath = '/p/' + project.id + '/api/development-requests?id=' + requestId;
  const decisionPath = '/p/' + project.id + '/api/development-request-decision';
  const http = createServer(async (req, res) => {
    let status = 'approved';
    if (req.method === 'POST' && req.url === decisionPath && req.headers.authorization === 'Bearer ' + key) {
      let body = '';
      for await (const part of req) body += part;
      const fields = JSON.parse(body);
      calls.push(fields);
      status = fields.action === 'open' ? 'awaiting' : fields.action;
    } else if (req.method !== 'GET' || req.url !== detailPath) {
      return res.writeHead(404).end();
    }
    res.writeHead(200, { 'Content-Type': 'application/json' })
      .end(JSON.stringify({ request: { ...entry, status }, brief, version }));
  });
  const client = new Client({ name: 'batch-approval-test', version: '1.0.0' }, { capabilities: { elicitation: { form: {} } } });
  try {
    await once(http.listen(0, '127.0.0.1'), 'listening');
    const origin = 'http://127.0.0.1:' + http.address().port;
    const cli = fileURLToPath(new URL('../scripts/policy-canvas.mjs', import.meta.url));
    let approvalMessage;
    client.setRequestHandler(ElicitRequestSchema, ({ params }) => {
      approvalMessage = params.message;
      return { action: 'accept', content: { approve: true } };
    });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [cli, 'mcp', '--url', origin], cwd: root }));
    const args = { projectId: project.id, requestId };
    const approved = await client.callTool({ name: 'policy_canvas_confirm_development_request', arguments: args });
    assert.equal(approved.structuredContent.status, 'approved');
    assert.deepEqual(approved.structuredContent.brief.batch, batch);
    assert.deepEqual(calls, [{ action: 'open', requestId }, { action: 'approved', requestId, version }]);
    const read = await client.callTool({ name: 'policy_canvas_development_requests', arguments: args });
    assert.deepEqual(read.structuredContent.brief.batch, batch);
    for (const text of [approvalMessage, approved.content[0].text, read.content[0].text]) {
      assert.match(text, /회의 녹음 .*기기 저장 영수증을 표시한다/);
      assert.match(text, /업로드 복구 .*같은 녹음 ID로 업로드를 재시도한다/);
      assert.match(text, /다시 녹음할 필요가 없다/);
    }
    const { stdout } = await promisify(execFile)(process.execPath,
      [cli, 'development-requests', '--url', origin, '--project', project.id, '--request', requestId], { cwd: root });
    const receipt = JSON.parse(stdout);
    assert.deepEqual(receipt.brief.batch, batch);
    assert.equal(receipt.version, version);
  } finally {
    await client.close();
    http.close();
    rmSync(root, { recursive: true, force: true });
  }
});
