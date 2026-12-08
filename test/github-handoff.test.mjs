import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { HandoffError, publishHandoff } from '../apps/api/dist/github-handoff.js';

const repository = 'example/private-project';
const id = 'a'.repeat(64);
const baseCommit = 'b'.repeat(40);
const commit = 'c'.repeat(40);
const tree = 'd'.repeat(40);
const input = {
  repository, id, title: '합성 요청', issueMarkdown: '승인된 합성 정책',
  files: { 'policy.feature': 'Feature: Example\n', 'prototype.html': '<p>Local fixture</p>', 'manifest.json': '{}' },
};
const prefix = 'repos/' + repository;
const branch = '/git/ref/heads/codex/canvas-handoff/' + id;
const folder = '.policy-canvas/handoffs/' + id;

function githubFixture() {
  let ref;
  let contents = [];
  const issues = [];
  const counts = { refs: 0, issues: 0 };
  const fixture = { counts, issues, visibility: 'private', push: true, loseResponse: false,
    failBeforeIssue: false, rejectIssue: false, corrupt: false };
  const sha = bytes => createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
  fixture.request = async (path, body, paginate) => {
    assert.ok(path.startsWith(prefix));
    const endpoint = path.slice(prefix.length);
    if (endpoint === '') return { full_name: repository, private: fixture.visibility === 'private',
      visibility: fixture.visibility, has_issues: true, permissions: { push: fixture.push }, default_branch: 'main' };
    if (endpoint === branch) {
      if (ref) return { object: { sha: ref } };
      throw new HandoffError(403, 'Missing', 404);
    }
    if (endpoint === '/git/ref/heads/main') return { object: { sha: baseCommit } };
    if (endpoint === '/git/commits/' + baseCommit) return { tree: { sha: tree } };
    if (endpoint === '/git/blobs') return { sha: sha(Buffer.from(body.content, body.encoding)) };
    if (endpoint === '/git/trees') {
      assert.equal(body.base_tree, tree);
      contents = body.tree.map(entry => {
        assert.ok(entry.path.startsWith(folder + '/'));
        return { name: entry.path.slice(folder.length + 1), type: 'file', sha: entry.sha };
      });
      return { sha: tree };
    }
    if (endpoint === '/git/commits') {
      assert.deepEqual(body.parents, [baseCommit]);
      return { sha: commit };
    }
    if (endpoint === '/git/refs') {
      assert.equal(body.ref, 'refs/heads/codex/canvas-handoff/' + id);
      counts.refs += 1;
      ref = body.sha;
      return { object: { sha: ref } };
    }
    if (endpoint === '/contents/' + folder + '?ref=' + commit) return fixture.corrupt ? contents.slice(1) : contents;
    if (endpoint.startsWith('/issues?')) return paginate ? [issues] : issues.slice(0, 1);
    if (endpoint === '/issues') {
      counts.issues += 1;
      if (fixture.failBeforeIssue) throw new HandoffError(502, 'Could not complete request');
      if (fixture.rejectIssue) throw new HandoffError(403, 'Permission revoked', 403);
      const issue = { number: 1, body: body.body };
      issues.push(issue);
      if (fixture.loseResponse) throw new HandoffError(502, 'Response lost');
      return issue;
    }
    throw Error('Unexpected endpoint ' + endpoint);
  };
  return fixture;
}

async function withState(run) {
  const directory = await mkdtemp(join(tmpdir(), 'policy-canvas-handoff-test-'));
  try {
    const fixture = githubFixture();
    await run(fixture, () => publishHandoff(input, directory, () => {}, fixture.request), directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test('public or read-only repository cannot receive a handoff', async () => {
  await withState(async (fixture, send) => {
    fixture.visibility = 'public';
    await assert.rejects(send, { status: 403 });
    fixture.visibility = 'private';
    fixture.push = false;
    await assert.rejects(send, { status: 403 });
    assert.deepEqual(fixture.counts, { refs: 0, issues: 0 });
  });
});

test('retry reuses the verified commit after permission failure and restores an issue after response loss', async () => {
  await withState(async (fixture, send) => {
    fixture.rejectIssue = true;
    await assert.rejects(send, { status: 403 });
    assert.deepEqual(fixture.counts, { refs: 1, issues: 1 });
    fixture.rejectIssue = false;
    fixture.loseResponse = true;
    await assert.rejects(send, { status: 502 });
    const restored = await send();
    assert.equal(restored.number, 1);
    assert.equal(restored.commit, commit);
    assert.match(restored.folderUrl, new RegExp('/tree/' + commit + '/'));
    assert.deepEqual(fixture.counts, { refs: 1, issues: 2 });
    fixture.corrupt = true;
    await assert.rejects(send, { status: 409 });
    assert.deepEqual(fixture.counts, { refs: 1, issues: 2 });
  });
});

test('an indeterminate attempt with no issue can be retried after the recovery window', async () => {
  await withState(async (fixture, send, directory) => {
    fixture.failBeforeIssue = true;
    await assert.rejects(send, { status: 502 });
    fixture.failBeforeIssue = false;
    await assert.rejects(send, { status: 409 });
    assert.deepEqual(fixture.counts, { refs: 1, issues: 1 });
    const attempts = join(directory, 'handoff-requests');
    const cutoff = new Date(Date.now() - 121_000);
    for (const file of await readdir(attempts)) await utimes(join(attempts, file), cutoff, cutoff);
    const restored = await send();
    assert.equal(restored.number, 1);
    assert.equal(fixture.issues.length, 1);
    assert.deepEqual(fixture.counts, { refs: 1, issues: 2 });
  });
});

test('operation handoff publishes the typed artifact list with pinned links', async () => {
  const operationFiles = {
    'policy.feature': 'Feature: Browser tools\n',
    'contract.json': '{"expected":{"tools":[]}}\n',
    'review.json': '{"revision":"' + 'e'.repeat(40) + '"}\n',
    'manifest.json': '{"revision":"' + 'e'.repeat(40) + '"}\n',
  };
  const directory = await mkdtemp(join(tmpdir(), 'policy-canvas-handoff-operation-'));
  try {
    const fixture = githubFixture();
    const issue = await publishHandoff({ ...input, title: '도구/API 요청',
      issueMarkdown: '실행 명령 `npm run --silent policy:probe:browser-tools-list`', files: operationFiles },
      directory, () => {}, fixture.request);
    assert.equal(issue.number, 1);
    const body = fixture.issues[0].body;
    for (const name of Object.keys(operationFiles)) {
      assert.match(body, new RegExp('\\[' + name + '\\]\\(https://github\\.com/' + repository + '/blob/' + commit + '/'));
    }
    assert.match(body, /npm run --silent /);
    await assert.rejects(publishHandoff({ ...input, files: { ...operationFiles, extra: 'x' } },
      directory, () => {}, fixture.request), { status: 409 });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
