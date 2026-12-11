import { randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';
import ipaddr from 'ipaddr.js';
import { chromium } from 'playwright-core';
import { hash } from './policy.mjs';

const loopbackNames = new Set(['localhost', '127.0.0.1', '[::1]']);
const forwardedHeaders = ['accept', 'accept-language', 'origin', 'referer', 'user-agent'];
const omittedHeaders = new Set(['connection', 'content-length', 'keep-alive', 'set-cookie', 'transfer-encoding', 'upgrade']);
const responseLimit = 2 * 1024 * 1024;
const imageLimit = 1024 * 1024;
const screenLabel = url => url.origin + url.pathname;

function parseWebUrl(value) {
  const url = URL.parse(value);
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) return;
  return url;
}

async function withAbort(operation, signal) {
  signal.throwIfAborted();
  let cancel;
  try {
    return await Promise.race([operation, new Promise((_, reject) => {
      cancel = () => reject(signal.reason);
      signal.addEventListener('abort', cancel, { once: true });
    })]);
  } finally { signal.removeEventListener('abort', cancel); }
}

async function resolveAddresses(url, local, signal) {
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const family = isIP(hostname);
  const addresses = family ? [{ address: hostname, family }] : await withAbort(lookup(hostname, { all: true }), signal);
  const allowed = local ? 'loopback' : 'unicast';
  // Use only the addresses checked here. The HTTP transport does not resolve the name again.
  return addresses.filter(({ address }) => ipaddr.process(address).range() === allowed);
}

function fetchResponse(url, addresses, method, headers, signal, consume) {
  return new Promise((resolve, reject) => {
    const request = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, {
      method, headers: { ...headers, 'accept-encoding': 'identity' }, agent: false, signal,
      lookup(_hostname, options, callback) {
        if (options.all) callback(null, addresses);
        else callback(null, addresses[0].address, addresses[0].family);
      },
    }, async response => {
      try {
        const { statusCode: status, headers } = response;
        if (status >= 300 && status < 400 && headers.location) {
          response.destroy();
          return resolve({ redirect: headers.location });
        }
        if (headers['content-encoding'] && headers['content-encoding'] !== 'identity') {
          response.destroy();
          throw new Error('Unsupported encoding');
        }
        const parts = [];
        let bytes = 0;
        for await (const part of response) {
          bytes += part.length;
          if (bytes > responseLimit || !consume(part.length)) throw new Error('Page response exceeds the limit');
          parts.push(part);
        }
        resolve({ status, headers: Object.fromEntries(Object.entries(headers)
          .filter(([name, value]) => typeof value === 'string' && !omittedHeaders.has(name))), body: Buffer.concat(parts) });
      } catch (error) { reject(error); }
    });
    request.once('error', reject);
    request.end();
  });
}

function pageNetwork(target, canvasOrigin, signal) {
  const localOrigin = loopbackNames.has(target.hostname) ? target.origin : null;
  const canvas = new URL(canvasOrigin);
  const port = url => url.port || (url.protocol === 'https:' ? '443' : '80');
  let requests = 0;
  let bytesLeft = 12 * 1024 * 1024;
  const consume = size => (bytesLeft -= size) >= 0;
  return async (value, method = 'GET', headers = {}) => {
    let url = parseWebUrl(value);
    for (let redirect = 0; url && redirect <= 4; redirect++) {
      signal.throwIfAborted();
      if (++requests > 60 || bytesLeft <= 0) return;
      const local = url.origin === localOrigin;
      if ((local && port(url) === port(canvas)) || (loopbackNames.has(url.hostname) && !local)) return;
      const addresses = await resolveAddresses(url, local, signal);
      if (!addresses.length) return;
      const response = await fetchResponse(url, addresses, method, headers, signal, consume);
      if (!response.redirect) return { url, ...response };
      const next = parseWebUrl(new URL(response.redirect, url).href);
      if (!next || (local && next.origin !== localOrigin)) return;
      if (!next.hash) next.hash = url.hash;
      url = next;
    }
  };
}

async function launchBrowser(signal) {
  for (const channel of ['chrome', 'msedge', undefined]) {
    signal.throwIfAborted();
    try {
      return await chromium.launch({ channel, chromiumSandbox: true, timeout: 4500, args: [
        // Intercepted requests are served by the restricted HTTP transport above. The browser has no direct route.
        '--proxy-server=http://127.0.0.1:1', '--proxy-bypass-list=<-loopback>',
        '--host-resolver-rules=MAP * ~NOTFOUND', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
      ] });
    } catch { /* Try another installed Chromium browser. */ }
  }
}

const sessionLimit = 150_000;
const textLimit = 24_000;
const viewport = { width: 1280, height: 900 };
const unavailable = '웹 화면 세션이 이미 종료되어 스크린샷을 만들 수 없습니다.';
const controlCharacters = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;
// Page text is untrusted data: no control or bidi characters, bounded size, split on a whole character.
function pageText(value) {
  const text = String(value).replace(controlCharacters, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (text.length <= textLimit) return { text, clipped: false };
  const cut = text.charCodeAt(textLimit - 1) >= 0xd800 && text.charCodeAt(textLimit - 1) <= 0xdbff ? textLimit - 1 : textLimit;
  return { text: text.slice(0, cut), clipped: true };
}
// Informational origin/path only, at most 512 UTF-8 bytes. The exact URL never leaves this module.
export function displayUrl(url) {
  const label = screenLabel(url);
  if (Buffer.byteLength(label) <= 512) return label;
  return Buffer.from(label).subarray(0, 508).toString('utf8').replace(/\uFFFD+$/, '') + '…';
}

// One page for one dialogue. The text read and the optional screenshot observe the same loaded page; there is no second
// navigation. Everything is torn down by close(), by the abort signal, or after the 150 s connector limit.
async function openWebSession(url, origin, signal) {
  const lifetime = AbortSignal.any([signal, AbortSignal.timeout(sessionLimit)]);
  const network = new AbortController();
  // The transport-entry layer fails every request, including in-flight ones, once this signal aborts.
  const load = pageNetwork(url, origin, AbortSignal.any([lifetime, AbortSignal.timeout(15_000), network.signal]));
  let browser;
  let browserClosed;
  let closed = false;
  const close = async () => {
    closed = true;
    network.abort();
    if (browser) browserClosed ??= browser.close().catch(() => {});
    await browserClosed;
  };
  lifetime.addEventListener('abort', () => { void close(); }, { once: true });
  try {
    const reply = await load(url.href, 'GET', { accept: 'text/html,application/xhtml+xml' });
    if (!reply || reply.status < 200 || reply.status >= 400 ||
        !/^(?:text\/html|application\/xhtml\+xml)(?:;|$)/i.test(reply.headers['content-type'] ?? '')) {
      await close();
      return { error: '웹 화면을 열지 못했습니다. 로그인 없이 열리는 웹 주소인지 확인해 주세요.' };
    }
    browser = await launchBrowser(lifetime);
    // A cancel that arrived while the browser was starting could not close it yet.
    if (closed || lifetime.aborted) { await close(); throw new Error('Closed'); }
    if (!browser) {
      await close();
      return { error: '웹 화면을 확인하려면 Canvas가 실행되는 기기에 Chrome, Edge 또는 Playwright Chromium이 필요합니다.' };
    }
    const context = await browser.newContext({ viewport, acceptDownloads: false, serviceWorkers: 'block' });
    const initial = new URL(reply.url);
    initial.hash = '';
    let initialResponse = reply;
    await context.routeWebSocket('**/*', socket => socket.close());
    await context.route('**/*', async route => {
      try {
        const request = route.request();
        const method = request.method();
        if (!['GET', 'HEAD'].includes(method)) return await route.abort('blockedbyclient');
        const headers = request.headers();
        const forwarded = Object.fromEntries(forwardedHeaders.filter(name => headers[name]).map(name => [name, headers[name]]));
        const response = method === 'GET' && initialResponse && request.url() === initial.href
          ? initialResponse : await load(request.url(), method, forwarded);
        if (response === initialResponse) initialResponse = undefined;
        if (!response) return await route.abort('blockedbyclient');
        await route.fulfill({ status: response.status, headers: response.headers, body: response.body });
      } catch { await route.abort('blockedbyclient').catch(() => {}); }
    });
    // The page may never open another page or popup; only the first one is the evidence page.
    let first = true;
    context.on('page', other => { if (first) first = false; else void other.close().catch(() => {}); });
    const page = await context.newPage();
    const navigation = await page.goto(reply.url.href, { waitUntil: 'domcontentloaded', timeout: 7500 });
    if (!navigation?.ok()) throw new Error('The page did not load');
    await page.waitForLoadState('load', { timeout: 1800 }).catch(() => {});
    const body = pageText(await page.locator('body').innerText({ timeout: 2500 }));
    const liveUrl = page.url();
    const finalUrl = parseWebUrl(liveUrl);
    if (!finalUrl) throw new Error('The page could not be read');
    // No more page traffic from here on: later timers, workers, beacons and prefetches fail at the transport.
    network.abort();
    const observedAt = new Date().toISOString();
    const final = displayUrl(finalUrl);
    let attempted = false;
    return {
      text: body.text, clipped: body.clipped,
      // Server-made facts about this observation. The model never supplies them.
      web: { url: final, observedAt },
      // Single use: observes the same page at the same live URL, then ends the session.
      async capture() {
        if (attempted || closed) return { status: 'unavailable', message: unavailable };
        attempted = true;
        try {
          if (page.url() !== liveUrl) return { status: 'url_changed', message: '읽은 뒤 페이지 주소가 바뀌어 스크린샷을 만들지 않았습니다.' };
          const image = await withAbort(page.screenshot({ type: 'jpeg', quality: 72, timeout: 3500 }), lifetime);
          if (closed) return { status: 'unavailable', message: unavailable };
          if (page.url() !== liveUrl) return { status: 'url_changed', message: '촬영 중 페이지 주소가 바뀌어 스크린샷을 사용하지 않았습니다.' };
          if (!image.length || image.length > imageLimit) return { status: 'failed', message: '스크린샷이 허용 크기를 넘었습니다.' };
          return { status: 'captured', image: { data: image.toString('base64'), mimeType: 'image/jpeg' },
            capture: { url: final, capturedAt: new Date().toISOString(), viewport } };
        } catch (error) {
          return error?.name === 'TimeoutError'
            ? { status: 'timeout', message: '스크린샷 시간이 초과되었습니다.' }
            : { status: closed ? 'unavailable' : 'failed', message: closed ? unavailable : '스크린샷을 만들지 못했습니다.' };
        } finally { await close(); }
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}

export function webScreenCard(text, origin, signal) {
  const urls = text.match(/https?:\/\/[^\s<>"'`]+/gi) ?? [];
  const url = urls.map(value => parseWebUrl(value.replace(/[)\]}.!,;]+$/, ''))).find(value => value && value.href.length <= 2048);
  if (!url) return;
  const version = hash(randomUUID());
  const own = new AbortController();
  let opened;
  let session;
  return {
    kind: 'web', label: displayUrl(url), version,
    summary: '사용자가 대화에 넣은 웹 주소의 렌더링 텍스트 (정확한 화면 모양이 필요할 때만 policy_context_screenshot)',
    // Text only. The page stays open for one optional capture until close() or the dialogue ends.
    read() {
      opened ??= openWebSession(url, origin, AbortSignal.any([signal, own.signal]))
        .then(result => {
          if ('error' in result) return result;
          const { capture, ...text } = result;
          session = capture;
          return { ...text, version };
        })
        .catch(() => ({ error: '웹 화면을 읽지 못했습니다. 주소와 실행 상태를 확인한 뒤 다시 시도해 주세요.' }));
      return opened;
    },
    async capture() { await opened; return session ? session() : { status: 'unavailable', message: unavailable }; },
    close() { own.abort(); },
  };
}
