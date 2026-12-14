import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createProjectHandler } from '../apps/api/dist/project.js';
import { jsonSnapshots } from '../apps/api/dist/state/snapshots.js';
import { migrateSnapshots, openSnapshots } from '../apps/api/dist/state/sqlite.js';

const key = 'c'.repeat(64);
const frameId = 'deleted-screen';
const requestId = 'dev-' + 'd'.repeat(32);
const version = 'e'.repeat(64);

function seed() {
  const brief = { formatVersion: 1, project: { id: 'fixture', name: 'Fixture' }, screen: { id: frameId, title: '삭제 화면' },
    build: { commit: '', artifact: '' }, title: '삭제 · 삭제 화면', gherkin: '', digest: 'a'.repeat(64), sourceSha256: 'b'.repeat(64),
    prototype: { interaction: 'document' }, repository: null,
    change: { action: 'delete', reviewedAt: '2026-12-13T00:00:00.000Z' } };
  return { revision: 1, screens: {}, deletedScreens: { [frameId]: { title: '삭제 화면', deletedAt: '2026-12-13T00:00:00.000Z' } },
    developmentRequests: { [requestId]: { id: requestId, sentAt: '2026-12-13T00:00:00.000Z', version, brief } },
    developmentRequestHistory: {} };
}

const backends = {
  json: root => ({ store: jsonSnapshots(root), close() {} }),
  sqlite: root => {
    assert.equal(migrateSnapshots(root), true);
    return openSnapshots(root);
  },
};

for (const [name, open] of Object.entries(backends)) {
  for (const decision of ['approved', 'declined']) {
    const oppositeDecision = decision === 'approved' ? 'declined' : 'approved';
    test(`development routes on ${name}: open, ${decision} and repeat requests persist one revision per write`, { timeout: 15000 }, async t => {
      const root = mkdtempSync(join(tmpdir(), 'canvas-development-routes-'));
      const persistence = open(root);
      t.after(() => { persistence.close(); rmSync(root, { recursive: true, force: true }); });
      assert.equal(persistence.store.save('workspace.json', 0, seed()), true);
      const server = createServer();
      await once(server.listen(0, '127.0.0.1'), 'listening');
      t.after(() => new Promise(resolve => server.close(resolve)));
      const origin = 'http://127.0.0.1:' + server.address().port;
      const location = { id: 'fixture', name: 'Fixture', repository: '', projectRoot: null, stateDirectory: root };
      const project = createProjectHandler(location, () => [location], origin, () => true, persistence.store, 'workspace.json', false, key);
      server.on('request', (req, res) => {
        project.handle(req, res, new URL(req.url, origin), '').catch(error => {
          res.writeHead(error.status ?? 500).end(error.message);
        });
      });
      const decide = (body, token = 'Bearer ' + key) => fetch(origin + '/api/development-request-decision', { method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token && { Authorization: token }) }, body: JSON.stringify(body) });
      const stored = () => persistence.store.read('workspace.json');

      assert.equal((await decide({ action: 'open', requestId }, null)).status, 403);
      assert.equal((await decide({ action: 'open', requestId }, 'Bearer ' + 'f'.repeat(64))).status, 403);
      assert.equal(stored().revision, 1);

      assert.equal((await decide({ action: decision, requestId, version })).status, 409);
      assert.equal(stored().revision, 1);

      const opened = await decide({ action: 'open', requestId });
      assert.equal(opened.status, 200);
      const openedBody = await opened.json();
      assert.equal(openedBody.request.status, 'awaiting');
      assert.equal(openedBody.version, version);
      assert.equal(stored().revision, 2);
      const openedAt = stored().developmentRequests[requestId].openedAt;
      assert.ok(openedAt);

      assert.equal((await decide({ action: 'open', requestId })).status, 200);
      assert.equal(stored().revision, 2);
      assert.equal(stored().developmentRequests[requestId].openedAt, openedAt);

      assert.equal((await decide({ action: decision, requestId, version: 'f'.repeat(64) })).status, 409);
      assert.equal(stored().revision, 2);

      const decided = await decide({ action: decision, requestId, version });
      assert.equal(decided.status, 200);
      assert.equal((await decided.json()).request.status, decision);
      assert.equal(stored().revision, 3);
      assert.equal(stored().developmentRequests[requestId].version, version);
      assert.equal(stored().developmentRequests[requestId].brief.title, '삭제 · 삭제 화면');
      assert.equal(stored().developmentRequests[requestId].brief.digest, 'a'.repeat(64));

      assert.equal((await decide({ action: decision, requestId, version })).status, 200);
      assert.equal(stored().revision, 3);
      assert.equal((await decide({ action: oppositeDecision, requestId, version })).status, 409);
      assert.equal(stored().revision, 3);

      const outbox = await (await fetch(origin + '/api/development-outbox')).json();
      assert.deepEqual(outbox.requests.map(entry => [entry.id, entry.status, entry.current]), [[requestId, decision, true]]);
      const list = await (await fetch(origin + '/api/development-requests')).json();
      assert.deepEqual(list.requests.map(entry => entry.id), [requestId]);
      const detail = await fetch(origin + '/api/development-requests?id=' + requestId);
      assert.equal(detail.status, decision === 'approved' ? 200 : 409);
      if (decision === 'approved') assert.equal((await detail.json()).brief.title, '삭제 · 삭제 화면');
    });
  }

  test(`development routes on ${name}: a queued record is saved through notifyDevelopmentRequests`, async t => {
    const root = mkdtempSync(join(tmpdir(), 'canvas-development-routes-'));
    const persistence = open(root);
    t.after(() => { persistence.close(); rmSync(root, { recursive: true, force: true }); });
    assert.equal(persistence.store.save('workspace.json', 0, seed()), true);
    const location = { id: 'fixture', name: 'Fixture', repository: '', projectRoot: null, stateDirectory: root };
    const project = createProjectHandler(location, () => [location], 'http://127.0.0.1:1', () => true, persistence.store, 'workspace.json', false, key,
      undefined, 'codex-thread');
    const notified = [];
    await project.notifyDevelopmentRequests(async notice => {
      assert.match(notice.approvalUrl, /developmentApproval=dev-d{32}/);
      notified.push([notice.projectId, notice.requestId]);
    });
    await project.notifyDevelopmentRequests(async () => assert.fail('already queued'));
    assert.deepEqual(notified, [['fixture', requestId]]);
    assert.equal(persistence.store.read('workspace.json').revision, 2);
    assert.ok(persistence.store.read('workspace.json').developmentRequests[requestId].queuedAt);
  });
}
