import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const macBrowsers = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
];
const browserNames = ['chromium', 'chromium-browser', 'google-chrome', 'microsoft-edge'];
const previewPolicy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; " +
  "img-src data: blob:; font-src data:; media-src data: blob:; frame-src data:; form-action 'none'; base-uri 'none'";

async function installedBrowser() {
  const candidates = process.platform === 'darwin' ? macBrowsers : process.platform === 'win32'
    ? [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean).flatMap(folder => [
      join(folder, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      join(folder, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    ]) : [];
  for (const folder of (process.env.PATH ?? '').split(delimiter).filter(Boolean)) {
    candidates.push(...browserNames.map(name => join(folder, name)));
  }
  for (const candidate of candidates) {
    try {
      await access(candidate, constants.X_OK);
      return candidate;
    } catch { /* Try the next installed Chromium browser. */ }
  }
}

export async function captureScreenPreview(preview, signal) {
  if (preview?.kind !== 'html' || !/<script\b/i.test(preview.html)) return preview;
  const browser = await installedBrowser();
  if (!browser) return preview;
  signal?.throwIfAborted();
  const directory = await mkdtemp(join(tmpdir(), 'policy-canvas-screen-preview-'));
  try {
    const width = Math.min(3200, Math.max(1, Math.round(preview.width)));
    const height = Math.min(3200, Math.max(1, Math.round(preview.height)));
    const policy = '<meta http-equiv="Content-Security-Policy" content="' + previewPolicy + '">';
    const source = preview.html.replace(/^(?:\uFEFF)?\s*(<!doctype[^>]*>)?/i, (_, doctype) => (doctype ?? '<!doctype html>') + policy);
    const data = Buffer.from(source).toString('base64');
    const page = '<!doctype html>' + policy + '<style>body{margin:0}iframe{display:block;border:0;width:100vw;height:100vh}</style>' +
      '<iframe sandbox="allow-scripts" src="data:text/html;base64,' + data + '"></iframe>';
    const input = join(directory, 'screen.html');
    const output = join(directory, 'screen.png');
    await writeFile(input, page, { mode: 0o600, signal });
    await run(browser, [
      '--headless', '--disable-gpu', '--no-first-run', '--disable-background-networking', '--disable-extensions',
      '--disable-component-update', '--hide-scrollbars', '--force-device-scale-factor=1',
      '--virtual-time-budget=1000', '--run-all-compositor-stages-before-draw',
      '--user-data-dir=' + join(directory, 'profile'), '--window-size=' + width + ',' + height,
      '--screenshot=' + output, pathToFileURL(input).href,
    ], { cwd: directory, timeout: 12_000, signal });
    const screenshot = await readFile(output, { signal });
    if (!screenshot.length || screenshot.length > 4 * 1024 * 1024) return preview;
    return { kind: 'image', src: 'data:image/png;base64,' + screenshot.toString('base64'), width, height };
  } catch {
    signal?.throwIfAborted();
    return preview;
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }).catch(() => {});
  }
}
