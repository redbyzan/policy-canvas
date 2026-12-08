import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';

async function port() {
  const listener = createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const result = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  return result;
}
async function start(entry, env) {
  const child = spawn(process.execPath, [entry], { cwd: process.cwd(), env, stdio: ['ignore', 'pipe', 'inherit'] });
  await Promise.race([once(child.stdout, 'data'), once(child, 'exit').then(() => { throw new Error('server failed to start'); })]);
  return child;
}
async function stop(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const done = once(child, 'exit');
  child.kill();
  await done;
}
function localRequest(url, options = {}) {
  return new Promise((resolve, reject) => {
    const req = httpRequest(url, options, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    });
    req.on('error', reject);
    req.end(options.body);
  });
}

test('same-origin device gateway denies anonymous API and exchanges a real local pairing ticket', { timeout: 30000 }, async () => {
  const state = await mkdtemp(join(tmpdir(), 'policy-gateway-parity-'));
  const upstreamPort = await port(), gatewayPort = await port(), pairingPort = await port();
  const secretFile = join(state, 'secret'), auditFile = join(state, 'audit.jsonl');
  let upstream, gateway;
  const origin = 'http://127.0.0.1:' + upstreamPort;
  try {
    upstream = await start('server.mjs', { ...process.env, POLICY_CANVAS_PORT: String(upstreamPort), POLICY_CANVAS_STATE: state, POLICY_CANVAS_PROJECT: join(state, 'missing') });
    gateway = await start('scripts/device-gateway.mjs', { ...process.env, POLICY_CANVAS_UPSTREAM: origin,
      POLICY_CANVAS_GATEWAY_PORT: String(gatewayPort), POLICY_CANVAS_PAIRING_IP: '127.0.0.1', POLICY_CANVAS_PAIRING_PORT: String(pairingPort),
      POLICY_CANVAS_TABLET_IP: '127.0.0.2', POLICY_CANVAS_DEVICE_SECRET: secretFile, POLICY_CANVAS_DEVICE_AUDIT: auditFile });
    const base = `http://127.0.0.1:${gatewayPort}`;
    const get = (path, headers = {}) => localRequest(base + path, { headers: { Host: 'canvas.reord.kr', ...headers } });
    assert.equal((await get('/api/workspace')).status, 401);
    assert.match((await get('/')).headers['content-security-policy'] || '', /frame-ancestors 'none'/);
    const korean = await get('/');
    assert.match(korean.body, /<html lang="ko">/);
    assert.match(korean.body, /href="\/\?lang=en"/);
    assert.match(korean.body, /이 브라우저에서 기기 연결이 필요합니다/);
    const english = await get('/screens?lang=en');
    assert.match(english.body, /<html lang="en">/);
    assert.match(english.body, /href="\/screens" lang="ko"/);
    assert.match(english.body, /\/open\?view=screens&amp;lang=en/);
    assert.match(english.body, /data-failed="Connection failed\./);
    assert.equal((await get('/_device/landing.css')).status, 200);
    assert.equal((await get('/screens?lang=en', { 'Sec-Fetch-Dest': 'iframe' })).status, 401);
    const pair = path => localRequest(`http://127.0.0.1:${pairingPort}${path}`, { headers: { Host: `127.0.0.1:${pairingPort}` } });
    const koreanTicket = await pair('/open');
    assert.equal(koreanTicket.status, 303);
    assert.equal(new URL(koreanTicket.headers.location).search, '');
    assert.equal((await pair('/open?lang=https://example.test')).status, 404);
    const ticketResponse = await pair('/open?view=screens&lang=en');
    assert.equal(ticketResponse.status, 303);
    const destination = new URL(ticketResponse.headers.location);
    assert.equal(destination.origin, 'https://canvas.reord.kr');
    assert.equal(destination.pathname + destination.search, '/screens?lang=en');
    const ticket = destination.hash.match(/device=([a-f0-9]{64})/)[1];
    const exchange = await localRequest(base + '/_device/exchange', { method: 'POST', headers: { Host: 'canvas.reord.kr', Origin: 'https://canvas.reord.kr', 'Content-Type': 'text/plain', 'Content-Length': Buffer.byteLength(ticket) }, body: ticket });
    assert.equal(exchange.status, 204);
    const cookie = exchange.headers['set-cookie'][0];
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Strict/);
    assert.match(cookie, /Secure/);
    const session = cookie.split(';')[0];
    const authed = await get('/api/workspace', { Cookie: session });
    assert.equal(authed.status, 200);
    const workspace = JSON.parse(authed.body);
    const body = JSON.stringify({ revision: workspace.state.revision });
    const post = source => localRequest(base + '/api/run', {
      method: 'POST',
      headers: { Host: 'canvas.reord.kr', Origin: source, Cookie: session, 'X-Policy-Session': workspace.requestKey,
        'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
      body,
    });
    assert.equal((await post('https://example.test')).status, 403);
    const result = await post('https://canvas.reord.kr');
    assert.equal(result.status, 409);
    assert.deepEqual(JSON.parse(result.body), { error: '선택한 화면의 Gherkin 원문을 먼저 승인해 주세요.' });
    assert.equal((await get('/api/workspace')).status, 401);
  } finally {
    await Promise.all([stop(gateway), stop(upstream)]);
    await rm(state, { recursive: true, force: true });
  }
});
