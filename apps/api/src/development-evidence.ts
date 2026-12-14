import { createHash, randomUUID } from 'node:crypto';
import { closeSync, constants, fstatSync, mkdirSync, openSync, readSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readUploads } from '../../../lib/attachments.mjs';
import type { DevelopmentEvidence } from './workspace.js';

const limit = 8 * 1024 * 1024;
const formats = new Map([
  ['.html', 'text/html'], ['.htm', 'text/html'], ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'], ['.webp', 'image/webp'],
] as const);
const utf8 = new TextDecoder('utf-8', { fatal: true });

function readEvidenceFile(path: string): Buffer {
  const descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const file = fstatSync(descriptor);
    if (!file.isFile() || !file.size || file.size > limit) throw new Error('8MB 이하의 파일을 선택해 주세요.');
    const bytes = Buffer.alloc(file.size);
    let offset = 0;
    while (offset < bytes.length) {
      const count = readSync(descriptor, bytes, offset, bytes.length - offset, offset);
      if (!count) throw new Error('파일을 읽는 중 내용이 바뀌었습니다. 다시 선택해 주세요.');
      offset += count;
    }
    return bytes;
  } finally {
    closeSync(descriptor);
  }
}

function inside(root: string, path: string) {
  const local = relative(root, path);
  return Boolean(local) && !isAbsolute(local) && local !== '..' && !local.startsWith('..' + sep) &&
    !['.git', 'node_modules'].some(directory => local.split(sep).includes(directory)) &&
    !local.startsWith(['.policy-canvas', 'state', ''].join(sep));
}

function resolveReportPath(input: unknown, productRoot: string | undefined) {
  if (!productRoot || typeof input !== 'string' || !input.trim() || input.length > 4096 || /[\x00-\x1f]/.test(input)) {
    throw new Error('프로젝트의 로컬 파일 경로를 입력하거나 파일을 선택해 주세요.');
  }
  try {
    const root = realpathSync(productRoot);
    const value = input.trim();
    const candidate = resolve(root, value.startsWith('file:') ? fileURLToPath(value) : value);
    const path = realpathSync(candidate);
    if (inside(root, candidate) && inside(root, path)) return { path, name: basename(candidate) };
  } catch { /* Do not return filesystem details from unregistered paths. */ }
  throw new Error('프로젝트 안의 파일 경로를 확인해 주세요. 프로젝트 밖의 파일은 파일 선택으로 첨부하세요.');
}

export function prepareEvidence(body: Record<string, unknown>, productRoot?: string) {
  const hasPath = body.path !== undefined;
  if (hasPath === (body.file !== undefined)) throw new Error('로컬 경로 또는 파일 선택 중 하나를 사용해 주세요.');
  let name, bytes;
  if (hasPath) {
    const file = resolveReportPath(body.path, productRoot);
    name = file.name;
    try { bytes = readEvidenceFile(file.path); }
    catch { throw new Error('경로의 파일을 읽을 수 없습니다. 8MB 이하인지 확인해 주세요.'); }
  } else {
    const file = body.file as { name?: unknown; data?: unknown } | null;
    name = file?.name;
    const data = file?.data;
    if (typeof data !== 'string') throw new Error('첨부할 파일을 선택해 주세요.');
    bytes = Buffer.from(data, 'base64');
    if (!bytes.length || bytes.length > limit || bytes.toString('base64') !== data) {
      throw new Error('8MB 이하의 파일을 선택해 주세요.');
    }
  }

  if (typeof name !== 'string' || !name.trim() || name.length > 180 || /[/\\\x00-\x1f\x7f]/.test(name)) {
    throw new Error('첨부할 파일 이름을 확인해 주세요.');
  }
  const extension = extname(name).toLowerCase() as Parameters<typeof formats.get>[0];
  const mime = formats.get(extension);
  if (!mime) throw new Error('HTML, PNG, JPEG 또는 WebP 파일을 선택해 주세요.');
  if (mime === 'text/html') {
    const html = utf8.decode(bytes);
    if (html.includes('\0') || !/<(?:!doctype\s+html|html|head|body|main|article|section|h[1-6]|p|div|img)\b/i.test(html)) {
      throw new Error('UTF-8로 저장한 HTML 보고서를 선택해 주세요.');
    }
  } else {
    readUploads([{ name, data: bytes.toString('base64') }]);
  }
  const id = createHash('sha256').update(mime).update('\0').update(bytes).digest('hex');
  const item: DevelopmentEvidence = { id, name, mime, size: bytes.length };
  return { item, bytes };
}

export function storeEvidence(directory: string, id: string, bytes: Buffer) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const target = resolve(directory, id);
  const temp = target + '.' + randomUUID();
  try {
    writeFileSync(temp, bytes, { mode: 0o600, flag: 'wx' });
    renameSync(temp, target);
  } finally {
    rmSync(temp, { force: true });
  }
}

export function readEvidence(directory: string, id: string) {
  return readEvidenceFile(resolve(directory, id));
}
