import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { isIPv4 } from 'node:net';
import { landingStyle, renderLanding } from './device-landing.mjs';

const host = 'canvas.reord.kr';
const origin = 'https://' + host;
const local = new URL(process.env.POLICY_CANVAS_UPSTREAM || 'http://127.0.0.1:18473');
const gatewayPort = Number(process.env.POLICY_CANVAS_GATEWAY_PORT || 18475);
const pairingIp = process.env.POLICY_CANVAS_PAIRING_IP;
const pairingPort = Number(process.env.POLICY_CANVAS_PAIRING_PORT || 58189);
const tabletIp = process.env.POLICY_CANVAS_TABLET_IP;
const auditFile = process.env.POLICY_CANVAS_DEVICE_AUDIT;
const secretFile = process.env.POLICY_CANVAS_DEVICE_SECRET;
if (local.protocol !== 'http:' || local.hostname !== '127.0.0.1' ||
    !isIPv4(pairingIp) || !isIPv4(tabletIp) || !secretFile || !auditFile) {
  throw new Error('Set a loopback upstream, Tailnet addresses and local gateway files.');
}
try { writeFileSync(secretFile, randomBytes(32), { mode: 0o600, flag: 'wx' }); }
catch (error) { if (error.code !== 'EEXIST') throw error; }
const secret = readFileSync(secretFile);
if (secret.length !== 32) throw new Error('Invalid gateway signing key.');
const cookieName = '__Host-policy-canvas';
const lifetime = 7 * 24 * 60 * 60;
const tickets = new Map();
const seen = new Map();

const signature = value => createHmac('sha256', secret).update(value).digest('base64url');
function readSession(req) {
  const raw = req.headers.cookie?.split(';').map(value => value.trim())
    .find(value => value.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  if (!raw || !/^(galaxy|mac)\.[0-9]{10}\.[a-f0-9]{32}\.[A-Za-z0-9_-]{43}$/.test(raw)) return;
  const [device, expires, id, sig] = raw.split('.');
  if (Number(expires) <= Math.floor(Date.now() / 1000)) return;
  const expected = signature([device, expires, id].join('.'));
  if (!timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) return;
  return { id, device, expires: Number(expires) };
}
function common(res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('X-Content-Type-Options', 'nosniff');
}
function finish(res, code, body = '', mime = 'text/plain; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': mime });
  res.end(body);
}
const pairingAddress = 'http://' + pairingIp + ':' + pairingPort + '/open';
const connect = `(async () => {
  const ticket = new URLSearchParams(location.hash.slice(1)).get('device');
  if (!ticket) return;
  const destination = location.pathname === '/screens' ? '/screens' : '/';
  history.replaceState(null, '', destination + location.search);
  const status = document.getElementById('status');
  const reconnect = document.getElementById('reconnect');
  status.textContent = status.dataset.connecting;
  reconnect.hidden = true;
  try {
    const response = await fetch('/_device/exchange', { method:'POST', headers:{'Content-Type':'text/plain'}, body:ticket });
    if (response.ok) return location.replace(destination);
  } catch {}
  status.textContent = status.dataset.failed;
  reconnect.hidden = false;
})();`;

function verify(req, res, session) {
  if (req.headers.origin !== origin) return finish(res, 403);
  const now = Math.floor(Date.now() / 1000);
  for (const [id, until] of seen) if (until <= now) seen.delete(id);
  if (!seen.has(session.id)) {
    const android = /Android/i.test(req.headers['user-agent'] || '');
    const browser = /SamsungBrowser/i.test(req.headers['user-agent'] || '') ? 'samsung' :
      /Chrome/i.test(req.headers['user-agent'] || '') ? 'chrome' : 'other';
    appendFileSync(auditFile, JSON.stringify({ at: new Date().toISOString(), device: session.device, android, browser,
      event: 'canvas-rendered' }) + '\n', { mode: 0o600 });
    seen.set(session.id, session.expires);
  }
  finish(res, 204);
}

async function exchange(req, res) {
  if (req.headers.origin !== origin || Number(req.headers['content-length']) !== 64) return finish(res, 403);
  let value = '';
  for await (const part of req) {
    value += part;
    if (value.length > 64) return finish(res, 400);
  }
  if (!/^[a-f0-9]{64}$/.test(value)) return finish(res, 400);
  const ticket = tickets.get(value);
  if (!ticket || ticket.until <= Date.now()) return finish(res, 403);
  tickets.delete(value);
  const token = [ticket.device, Math.floor(Date.now() / 1000) + lifetime, randomBytes(16).toString('hex')].join('.');
  res.setHeader('Set-Cookie', cookieName + '=' + token + '.' + signature(token) +
    '; Path=/; Max-Age=' + lifetime + '; Secure; HttpOnly; SameSite=Strict');
  finish(res, 204);
}

function proxy(req, res, path) {
  if (req.method === 'POST' && req.headers.origin !== origin) return finish(res, 403);
  if (!['GET', 'HEAD', 'POST'].includes(req.method)) return finish(res, 405);
  const headers = { ...req.headers, host: local.host };
  for (const name of Object.keys(headers)) {
    if (name === 'cookie' || name === 'authorization' || name.startsWith('cf-') || name.startsWith('x-forwarded-')) delete headers[name];
  }
  if (headers.origin === origin) headers.origin = local.origin;
  const upstream = request(local, { path, method: req.method, headers, timeout: 180_000 }, response => {
    const outgoing = { ...response.headers, 'cache-control': 'private, no-store' };
    delete outgoing['set-cookie'];
    res.writeHead(response.statusCode || 502, outgoing);
    response.pipe(res);
  });
  upstream.on('timeout', () => upstream.destroy());
  upstream.on('error', () => {
    if (!res.headersSent) finish(res, 502, '정책 캔버스 연결을 확인하고 있습니다.');
    else res.destroy();
  });
  req.pipe(upstream);
}

createServer(async (req, res) => {
  common(res);
  try {
    if (req.headers.host !== host || !req.url?.startsWith('/') || req.url.startsWith('//')) return finish(res, 404);
    const url = new URL(req.url, origin);
    const session = readSession(req);
    if (req.method === 'POST' && url.pathname === '/_device/exchange') return await exchange(req, res);
    if (req.method === 'POST' && url.pathname === '/_device/ready' && session) return verify(req, res, session);
    if (!session) {
      if (req.method === 'GET' && url.pathname === '/_device/landing.css') return finish(res, 200, landingStyle, 'text/css; charset=utf-8');
      if (req.method === 'GET' && url.pathname === '/_device/connect.js') return finish(res, 200, connect, 'text/javascript; charset=utf-8');
      if ((req.method === 'GET' || req.method === 'HEAD') && (url.pathname === '/' || url.pathname === '/screens') &&
          req.headers['sec-fetch-dest'] !== 'iframe') {
        res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'");
        const language = url.searchParams.get('lang') === 'en' ? 'en' : 'ko';
        return finish(res, 200, req.method === 'HEAD' ? '' : renderLanding(url.pathname, language, pairingAddress), 'text/html; charset=utf-8');
      }
      return finish(res, 401, '이 기기의 연결 링크를 열어 주세요.');
    }
    return proxy(req, res, url.pathname + url.search);
  } catch {
    if (!res.headersSent) finish(res, 400);
    else res.destroy();
  }
}).listen(gatewayPort, '127.0.0.1', () => console.log('정책 캔버스 HTTPS gateway ready'));

const pairingLocations = new Map([
  ['/open', '/'],
  ['/open?view=screens', '/screens'],
  ['/open?lang=en', '/?lang=en'],
  ['/open?view=screens&lang=en', '/screens?lang=en'],
]);

createServer((req, res) => {
  common(res);
  const ip = req.socket.remoteAddress;
  const destination = pairingLocations.get(req.url);
  if (req.method !== 'GET' || !destination || req.headers.host !== pairingIp + ':' + pairingPort ||
      (ip !== pairingIp && ip !== tabletIp)) return finish(res, 404);
  const now = Date.now();
  for (const [value, ticket] of tickets) if (ticket.until <= now) tickets.delete(value);
  if (tickets.size >= 32) return finish(res, 429);
  const token = randomBytes(32).toString('hex');
  tickets.set(token, { device: ip === tabletIp ? 'galaxy' : 'mac', until: now + 120_000 });
  res.writeHead(303, { Location: origin + destination + '#device=' + token });
  res.end();
}).listen(pairingPort, pairingIp, () => console.log('정책 캔버스 기기 연결 ready'));
