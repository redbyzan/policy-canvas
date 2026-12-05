import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { get } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('HTTP에서 승인 전에 프레임 생성과 검수를 차단하고 개발 요청 라우트를 제공하지 않는다', { timeout: 10000 }, async () => {
  const state = await mkdtemp(join(tmpdir(), 'policy-canvas-test-'));
  const listener = createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  const child = spawn(process.execPath, ['server.mjs'], {
    env: { ...process.env, POLICY_CANVAS_PORT: String(port), POLICY_CANVAS_STATE: state },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  try {
    await Promise.race([once(child.stdout, 'data'), once(child, 'exit').then(() => { throw new Error('서버가 시작되지 않았습니다.'); })]);
    const origin = 'http://127.0.0.1:' + port;
    const workspace = await (await fetch(origin + '/api/workspace')).json();
    const send = (path, source = origin, body = {}) => fetch(origin + '/api/' + path, {
      method: 'POST', headers: { Origin: source, 'Content-Type': 'application/json', 'X-Policy-Session': workspace.requestKey },
      body: JSON.stringify({ revision: workspace.state.revision, ...body }),
    });
    for (const action of ['approve', 'run', 'review']) {
      assert.equal((await send(action)).status, 409, action);
    }
    assert.equal((await send('issue')).status, 404);
    assert.equal((await send('review', origin, { frameId: '__proto__' })).status, 409);
    assert.equal((await send('review', 'https://example.test')).status, 403);
    const spoofed = await new Promise((resolve, reject) => get(origin + '/api/workspace', {
      headers: { Host: 'example.test' },
    }, response => {
      response.resume();
      resolve(response.statusCode);
    }).on('error', reject));
    assert.equal(spoofed, 421);
  } finally {
    const closed = once(child, 'exit');
    child.kill();
    await closed;
    await rm(state, { recursive: true, force: true });
  }
});
