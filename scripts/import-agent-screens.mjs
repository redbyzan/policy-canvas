import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { hash } from '../lib/policy.mjs';
import { openScreen } from './agent-screens/actions.mjs';
import { readRegisteredPolicies } from './agent-screens/registered-policies.mjs';
import { screenCatalog } from './agent-screens/manifest.mjs';

const run = promisify(execFile);
const [checkout, policyCheckout, output] = process.argv.slice(2);
if (!checkout || !policyCheckout || !output || !process.env.POLICY_CANVAS_PLAYWRIGHT) {
  throw new Error('POLICY_CANVAS_PLAYWRIGHT=<playwright-core 경로> npm run import:agent -- <제품 unad-agent> <채팅 정책 unad-agent> <새 출력 폴더>');
}
const product = resolve(checkout);
const policy = resolve(policyCheckout);
const ui = join(product, 'prototypes/unad-agent-ui');
const scripts = fileURLToPath(new URL('./agent-screens/', import.meta.url));
const browserModule = pathToFileURL(resolve(process.env.POLICY_CANVAS_PLAYWRIGHT, 'index.mjs'));
const { chromium } = await import(browserModule);
const { build } = await import(pathToFileURL(join(product, 'node_modules/esbuild/lib/main.js')));
const git = args => run('git', args, { cwd: product });
const commit = (await git(['rev-parse', 'HEAD'])).stdout.trim();
if ((await git(['status', '--porcelain', '--untracked-files=no', '--', '.'])).stdout.trim()) {
  throw new Error('제품 소스에는 기록된 커밋과 같은 파일이 필요합니다.');
}
const verification = await run('git', ['status', '--porcelain', '--untracked-files=no', '--', 'policies'], { cwd: policy });
if (verification.stdout.trim()) throw new Error('등록 정책 파일에 커밋되지 않은 변경이 있습니다.');
const policyCommit = (await run('git', ['rev-parse', 'HEAD'], { cwd: policy })).stdout.trim();
const work = await mkdtemp(join(tmpdir(), 'canvas-agent-screens-'));
const staging = resolve(output + '.staging');
await mkdir(staging);
let browser;
let server;
const script = code => '<script>' + code.replace(/<\/script/gi, '<\\/script') + '</script>';
async function fixture(platform) {
  const result = await build({
    entryPoints: [join(scripts, platform + '.mjs')], write: false, bundle: true, platform: 'browser', format: 'iife',
    plugins: [{ name: 'product-source', setup(context) {
      context.onResolve({ filter: /^agent-ui\// }, args => ({ path: join(ui, args.path.slice('agent-ui/'.length)) }));
      context.onResolve({ filter: /^policy-fixture$/ }, () => ({
        path: join(policy, 'prototypes/unad-agent-ui/policy-demo/fixture.ts'),
      }));
    } }],
  });
  return result.outputFiles[0].text;
}
async function source(platform, entry, env) {
  const destination = join(work, platform + '.html');
  await run(process.execPath, ['--experimental-strip-types', entry, destination], { cwd: product, env, timeout: 120000 });
  return readFile(destination, 'utf8');
}
try {
  const [desktop, mobile, desktopFixture, mobileFixture] = await Promise.all([
    source('desktop', join(ui, 'export.mts'), { ...process.env, UNAD_AGENT_PRODUCT_CHAT: '1' }),
    source('mobile', join(ui, 'remote/export.mts'), process.env),
    fixture('desktop'),
    fixture('mobile'),
  ]);
  const replaceProductScript = (html, replace) => {
    const boundary = html.lastIndexOf('<script>');
    const close = html.lastIndexOf('</script>');
    if (boundary < 0 || close < boundary) throw new Error('제품 HTML 스크립트가 없습니다.');
    return html.slice(0, boundary) + replace(html.slice(boundary, close + 9)) + html.slice(close + 9);
  };
  const pages = {
    pc: replaceProductScript(desktop, original => script(desktopFixture) + original),
    phone: replaceProductScript(mobile, () => script(mobileFixture))
      .replace(/<meta http-equiv="Content-Security-Policy" content="[^"]+">/,
        '<meta http-equiv="Content-Security-Policy" content="default-src none; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; font-src data:; img-src data: blob:">'),
  };
  server = createServer((req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname.slice(1);
    if (!Object.hasOwn(pages, path)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(pages[path]);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({ executablePath: process.env.POLICY_CANVAS_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });
  let workspacePicture;
  async function capture(screen) {
    const viewport = { width: screen.width, height: screen.height };
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1, locale: 'ko-KR', timezoneId: 'Asia/Seoul',
      isMobile: screen.renderer === 'phone', hasTouch: screen.renderer === 'phone', serviceWorkers: 'block' });
    await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const page = await context.newPage();
    if (screen.variant === 'workspace') {
      await page.addInitScript(value => { window.inventoryWorkspacePicture = value; }, workspacePicture);
    }
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(4500);
    try {
      await page.goto(origin + '/' + screen.renderer + '?variant=' + screen.variant);
      if (screen.renderer === 'pc') {
        await page.locator('#layout.desktop-chat').waitFor();
        if (screen.variant !== 'signed-out') await page.getByText('주간 지표 검토', { exact: true }).filter({ visible: true }).first().waitFor();
      } else await page.locator('html[data-inventory-ready]').waitFor({ state: 'attached' });
      await openScreen(page, screen);
      if (screen.variant === 'workspace') await page.locator('.remote-workspace-canvas canvas[width="1280"], .remote-workspace canvas[width="1280"]').waitFor();
      if (screen.variant === 'workspace-error') await page.getByText(/PC 화면을 불러오지 못했습니다/).waitFor();
      await page.evaluate(async () => { await document.fonts.ready; return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
      if (errors.length) throw new Error(errors.join(', '));
      const png = join(work, screen.id + '.png');
      const webp = join(staging, screen.id + '.webp');
      await page.screenshot({ path: png, animations: 'disabled' });
      if (screen.id === 'agent-pc-chat') workspacePicture = 'data:image/jpeg;base64,' +
        (await page.screenshot({ type: 'jpeg', quality: 80, animations: 'disabled' })).toString('base64');
      await run('cwebp', ['-quiet', '-q', '89', png, '-o', webp]);
      const { action, variant, ...frame } = screen;
      const bytes = await readFile(webp);
      console.log('ok ' + screen.id);
      return { ...frame, sha256: hash(bytes) };
    } catch (error) {
      const visible = await page.locator('body').innerText().catch(() => '');
      console.error('failed ' + screen.id + ': ' + String(error).slice(0, 260) + ' | ' + errors.join(', ') + ' | ' + visible.replace(/\s+/g, ' ').slice(-560));
      return null;
    } finally {
      await context.close();
    }
  }
  const frames = [];
  const primary = screenCatalog.findIndex(screen => screen.id === 'agent-pc-chat');
  frames[primary] = await capture(screenCatalog[primary]);
  const remaining = screenCatalog.entries();
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (const [index, screen] of remaining) if (index !== primary) frames[index] = await capture(screen);
  }));
  if (frames.some(frame => !frame)) throw new Error(frames.filter(frame => !frame).length + '개 화면 캡처 실패');
  const policies = await readRegisteredPolicies(policy, policyCommit, frames);
  await writeFile(join(staging, 'index.json'), JSON.stringify({ commit, frames, policies }, null, 2) + '\n');
  await rename(staging, resolve(output));
} finally {
  await browser?.close();
  server?.close();
  await rm(work, { recursive: true, force: true });
  await rm(staging, { recursive: true, force: true });
}
