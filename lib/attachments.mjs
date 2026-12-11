import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { attachmentBytes, attachmentFormat, attachmentLimit, attachmentRequestBytes } from './attachment-rules.mjs';

export { attachmentRequestBytes };

const execute = promisify(execFile);
const officeText = fileURLToPath(new URL('./office-text.py', import.meta.url));
const textLimit = 16_000;
const decoder = new TextDecoder('utf-8', { fatal: true });

function matchesImage(format, bytes) {
  if (format === 'png') return bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
  if (format === 'webp') return bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
  return bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'));
}

export function readUploads(value, formatFor = attachmentFormat) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > attachmentLimit) throw new Error('파일은 최대 4개까지 첨부해 주세요.');
  let total = 0;
  return value.map(entry => {
    const name = typeof entry?.name === 'string' ? entry.name.trim().normalize() : '';
    const type = formatFor(name);
    if (!name || name.length > 180 || /[/\\\x00-\x1f\x7f]/.test(name) || !type) {
      throw new Error('지원하는 이름과 형식의 파일을 선택해 주세요.');
    }
    const encoded = entry.data;
    if (typeof encoded !== 'string' || encoded.length > attachmentRequestBytes) throw new Error('첨부 파일을 다시 선택해 주세요.');
    const bytes = Buffer.from(encoded, 'base64');
    total += bytes.length;
    if (total > attachmentBytes) throw new Error('첨부 파일의 합계는 8MB까지입니다.');
    if (!bytes.length || bytes.toString('base64') !== encoded) throw new Error('비어 있거나 잘못된 파일입니다.');
    if (type.kind === 'image' && !matchesImage(type.format, bytes)) throw new Error('이미지 내용이 확장자와 일치하지 않습니다.');
    if (type.format === 'pdf' && !bytes.subarray(0, 1024).includes('%PDF-')) throw new Error('올바른 PDF 파일을 선택해 주세요.');
    if (['docx', 'xlsx', 'pptx'].includes(type.format) && bytes.toString('hex', 0, 4) !== '504b0304') {
      throw new Error('올바른 Office 파일을 선택해 주세요.');
    }
    return { name, ...type, bytes };
  });
}

export async function attachmentInputs(uploads, directory, signal) {
  const images = [];
  const documents = [];
  for (const [index, upload] of uploads.entries()) {
    signal?.throwIfAborted();
    const { name, kind, format, bytes } = upload;
    const path = join(directory, 'attachment-' + index + '.' + format);
    if (kind === 'image') {
      await writeFile(path, bytes, { mode: 0o600, signal });
      images.push({ type: 'localImage', path });
      continue;
    }
    let text;
    try {
      if (['pdf', 'docx', 'xlsx'].includes(format)) {
        await writeFile(path, bytes, { mode: 0o600, signal });
        const options = { cwd: directory, signal, maxBuffer: 512_000, timeout: 10_000 };
        text = format === 'pdf'
          ? (await execute('pdftotext', ['-f', '1', '-l', '20', '-enc', 'UTF-8', path, '-'], options)).stdout
          : (await execute('python3', ['-I', officeText, format, path], options)).stdout;
      } else {
        text = decoder.decode(bytes);
      }
    } catch {
      signal?.throwIfAborted();
      throw new Error(name + '에서 텍스트를 읽지 못했습니다.');
    }
    const content = text.trim();
    if (!content || content.includes('\0')) throw new Error(name + '에서 읽을 수 있는 텍스트가 없습니다.');
    documents.push({ name, text: content.slice(0, textLimit), truncated: content.length > textLimit });
  }
  return { images, documents };
}
