import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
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
