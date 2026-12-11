import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import MarkdownIt from 'markdown-it';
import { readUploads } from './attachments.mjs';
import { canvasFileFormat } from './attachment-rules.mjs';

const run = promisify(execFile);
const markdown = new MarkdownIt({ html: false, linkify: false });
const imageTypes = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
const decoder = new TextDecoder('utf-8', { fatal: true });
const fileId = /^file-[a-f0-9]{32}$/;
const officeProfile = '<?xml version="1.0" encoding="UTF-8"?>' +
  '<oor:items xmlns:oor="http://openoffice.org/2001/registry"><item oor:path="/org.openoffice.Office.Common/Security/Scripting">' +
  '<prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop></item></oor:items>';
const previewStyles = '<meta charset="utf-8"><style>body{margin:16px;color:#202124;background:#fff;font:15px/1.6 system-ui}' +
  'table{border-collapse:collapse}th,td{border:1px solid #aaa;padding:4px 8px}pre{white-space:pre-wrap}img{max-width:100%}</style>';

export function parseCanvasFiles(items, x, y) {
  const uploads = readUploads(items, canvasFileFormat);
  if (!uploads.length || ![x,y].every(value => Number.isFinite(value) && Math.abs(value) <= 100000)) {
    throw new Error('캔버스에 놓을 파일과 위치를 확인해 주세요.');
  }
  return uploads.map((upload, index) => ({ upload, x: Math.round(x + (index % 2) * 480), y: Math.round(y + Math.floor(index / 2) * 410) }));
}

async function convertOffice(path, directory, format, signal) {
  const profile = join(directory, 'profile');
  await mkdir(join(profile, 'user'), { recursive: true });
  await writeFile(join(profile, 'user', 'registrymodifications.xcu'), officeProfile, { signal });
  const choices = ['soffice', ...(process.platform === 'darwin' ? ['/Applications/LibreOffice.app/Contents/MacOS/soffice'] : ['libreoffice'])];
  const exportType = ['xls', 'xlsx'].includes(format)
    ? 'pdf:calc_pdf_Export:{"SinglePageSheets":{"type":"boolean","value":"true"}}' : 'pdf';
  try {
    for (const command of choices) {
      try {
        await run(command, ['-env:UserInstallation=' + pathToFileURL(profile).href, '--headless', '--norestore',
          '--convert-to', exportType, '--outdir', directory, path], { cwd: directory, signal, timeout: 25000 });
        return;
      } catch (error) {
        signal?.throwIfAborted();
        if (error.code !== 'ENOENT') throw new Error('Office 파일을 미리보기로 변환하지 못했습니다.');
      }
    }
    throw new Error('Office 파일 미리보기에 LibreOffice가 필요합니다.');
  } finally {
    await rm(profile, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
}

async function pdfPage(path, page, signal) {
  const { stdout } = await run('pdftoppm', ['-f', String(page), '-l', String(page), '-singlefile', '-scale-to', '1400', '-png', path], {
    signal, encoding: 'buffer', timeout: 12000, maxBuffer: 8 * 1024 * 1024,
  });
  if (!stdout.length) throw new Error('문서 페이지를 읽지 못했습니다.');
  return stdout;
}

async function saveFile(root, { upload, x, y }, ids, signal) {
  const { name, format, bytes } = upload;
  const id = 'file-' + randomBytes(16).toString('hex');
  const directory = join(root, id);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  ids.push(id);
  const path = join(directory, 'source.' + format);
  await writeFile(path, bytes, { mode: 0o600, signal });
  const file = { id, name, format, x, y };
  if (imageTypes[format]) return { ...file, preview: 'image' };
  if (['md','htm','html'].includes(format)) {
    let source;
    try { source = decoder.decode(bytes); }
    catch { throw new Error('HTML 및 Markdown은 UTF-8 파일로 올려 주세요.'); }
    if (source.includes('\0') || !source.trim()) throw new Error('표시할 문서 내용이 없습니다.');
    const preview = format === 'md' ? '<!doctype html>' + previewStyles + markdown.render(source) : source;
    await writeFile(join(directory, 'preview.html'), preview, { mode: 0o600, signal });
    await writeFile(join(directory, 'reference.txt'), source.slice(0, 24000), { mode: 0o600, signal });
    return { ...file, preview: 'html' };
  }
  if (format !== 'pdf') await convertOffice(path, directory, format, signal);
  const pdf = join(directory, 'source.pdf');
  try {
    await access(pdf);
    const { stdout: metadata } = await run('pdfinfo', [pdf], { signal, timeout: 10000, env: { ...process.env, LC_ALL: 'C' } });
    const pages = Number(/^Pages:\s+(\d+)/m.exec(metadata)?.[1]);
    if (!Number.isSafeInteger(pages) || pages < 1) throw new Error('Missing pages');
    const first = await pdfPage(pdf, 1, signal);
    await writeFile(join(directory, 'first.png'), first, { mode: 0o600, signal });
    const written = await run('pdftotext', ['-f', '1', '-l', String(Math.min(pages, 20)), '-layout', '-enc', 'UTF-8', pdf, '-'],
      { signal, timeout: 10000, maxBuffer: 512000 }).catch(() => null);
    signal?.throwIfAborted();
    if (written?.stdout.trim()) await writeFile(join(directory, 'reference.txt'), written.stdout.trim().slice(0, 24000), { mode: 0o600, signal });
    return { ...file, preview: 'pages', pages };
  } catch {
    signal?.throwIfAborted();
    throw new Error('문서를 미리 볼 수 없습니다. 올바른 파일인지와 Poppler 설치를 확인해 주세요.');
  }
}

export async function storeCanvasFiles(root, pending, commit, signal) {
  const ids = [];
  try {
    const files = [];
    for (const item of pending) files.push(await saveFile(root, item, ids, signal));
    signal?.throwIfAborted();
    commit(files);
    return files;
  } catch (error) {
    await Promise.allSettled(ids.map(id => rm(join(root, id), { recursive: true, force: true })));
    throw error;
  }
}

export async function readCanvasPreview(root, file, page, signal) {
  if (!fileId.test(file.id)) throw new Error('파일을 찾지 못했습니다.');
  const directory = join(root, file.id);
  if (file.preview === 'html') return { type: 'text/html; charset=utf-8', data: await readFile(join(directory, 'preview.html'), { signal }) };
  if (file.preview === 'image') return { type: imageTypes[file.format], data: await readFile(join(directory, 'source.' + file.format), { signal }) };
  if (!Number.isInteger(page) || page < 1 || page > file.pages) throw new Error('문서 페이지를 확인해 주세요.');
  const data = page === 1 ? await readFile(join(directory, 'first.png'), { signal }) : await pdfPage(join(directory, 'source.pdf'), page, signal);
  return { type: 'image/png', data };
}

export async function canvasFileReference(root, file, signal) {
  if (!fileId.test(file.id)) throw new Error('참고 파일을 찾지 못했습니다.');
  const directory = join(root, file.id);
  const image = file.preview === 'image' ? join(directory, 'source.' + file.format) :
    file.preview === 'pages' ? join(directory, 'first.png') : undefined;
  if (image) await access(image);
  const text = file.preview === 'image' ? undefined :
    await readFile(join(directory, 'reference.txt'), { encoding: 'utf8', signal }).catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return undefined;
    });
  return { name: file.name, text, image };
}
