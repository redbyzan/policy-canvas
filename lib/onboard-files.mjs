import { lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';

export class OnboardError extends Error {}
export const reject = message => { throw new OnboardError(message); };

const inside = (root, target) => {
  const local = relative(root, target);
  return local !== '' && local !== '..' && !local.startsWith('..' + sep) && !isAbsolute(local);
};

// Repo-contained regular file: no absolute paths, no "..", no symlinks, bounded size.
export function readRepoFile(root, value, label, maxBytes) {
  if (typeof value !== 'string' || !value.trim() || value.includes('\0') || isAbsolute(value)) {
    reject(label + ' 경로는 저장소 상대 경로여야 합니다.');
  }
  const target = resolve(root, value);
  if (!inside(root, target)) reject(label + ' 경로가 저장소를 벗어납니다: ' + value);
  let link;
  try { link = lstatSync(target); } catch { reject(label + ' 파일을 찾지 못했습니다: ' + value); }
  if (link.isSymbolicLink()) reject(label + ' 경로는 심볼릭 링크일 수 없습니다: ' + value);
  const real = realpathSync(target);
  if (!inside(realpathSync(root), real)) reject(label + ' 경로가 저장소를 벗어납니다: ' + value);
  const info = statSync(real);
  if (!info.isFile()) reject(label + ' 경로는 일반 파일이어야 합니다: ' + value);
  if (info.size > maxBytes) reject(label + ' 파일이 너무 큽니다: ' + value);
  return readFileSync(real);
}

// Every existing component of a path below root must be a real directory, never a symlink.
export function assertPlainDirectories(root, segments) {
  let current = root;
  for (const segment of segments) {
    current = resolve(current, segment);
    let info;
    try { info = lstatSync(current); } catch (error) { if (error.code === 'ENOENT') return; throw error; }
    if (info.isSymbolicLink() || !info.isDirectory()) reject('출력 경로에 심볼릭 링크나 파일이 있습니다: ' + relative(root, current));
  }
}

export function imageSize(bytes) {
  if (bytes.length > 24 && bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' && bytes.toString('ascii', 12, 16) === 'IHDR') {
    return { type: 'image/png', width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (bytes.length > 30 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') {
    const kind = bytes.toString('ascii', 12, 16);
    if (kind === 'VP8 ') return { type: 'image/webp', width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
    if (kind === 'VP8L') {
      const bits = bytes.readUInt32LE(21);
      return { type: 'image/webp', width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (kind === 'VP8X') return { type: 'image/webp', width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 };
  }
  return reject('PNG 또는 WebP 화면 캡처만 등록할 수 있습니다.');
}
