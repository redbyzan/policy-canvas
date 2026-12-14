import type { Response } from 'express';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { attachmentInputs, readUploads, type DocumentPreview, type Upload } from '../../../../lib/attachments.mjs';
import type { Message } from '../../../../lib/policy.mjs';
import { reject, respond } from '../http.js';
import { errorCode } from '../state/snapshots.js';

export function storeDialogue(attachmentRoot: string, user: Message, uploads: Upload[], documents: DocumentPreview[], commit: () => void) {
  if (!uploads.length) return commit();
  const turnId = randomBytes(16).toString('hex');
  const directory = resolve(attachmentRoot, turnId);
  mkdirSync(attachmentRoot, { recursive: true, mode: 0o700 });
  mkdirSync(directory, { mode: 0o700 });
  try {
    let documentIndex = 0;
    user.attachments = uploads.map(({ name, kind, bytes }, index) => {
      const content = kind === 'image' ? bytes : JSON.stringify(documents[documentIndex++]);
      writeFileSync(resolve(directory, String(index)), content, { mode: 0o600, flag: 'wx' });
      return { name, kind, previewId: turnId + '-' + index };
    });
    commit();
  } catch (error) {
    rmSync(directory, { recursive: true, force: true });
    throw error;
  }
}

export function sentAttachmentPreview(attachmentRoot: string, id: unknown, history: () => Message[]) {
  const [, turnId, index] = (typeof id === 'string' && /^([a-f0-9]{32})-(\d{1,2})$/.exec(id)) || [];
  if (!turnId || index === undefined) reject('이 대화에서 첨부 파일을 찾지 못했습니다.', 404);
  const file = history().flatMap(message => message.attachments ?? []).find(entry => entry.previewId === id);
  if (!file) reject('이 대화에서 첨부 파일을 찾지 못했습니다.', 404);
  let content: Buffer;
  try { content = readFileSync(resolve(attachmentRoot, turnId, index)); }
  catch (error) {
    if (errorCode(error) === 'ENOENT') reject('첨부 파일의 미리보기를 찾지 못했습니다.', 404);
    throw error;
  }
  if (file.kind === 'document') return { kind: file.kind, ...JSON.parse(content.toString('utf8')) };
  const name = file.name.toLowerCase();
  const mediaType = name.endsWith('.png') ? 'image/png' : name.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
  return { kind: file.kind, mediaType, data: content.toString('base64') };
}

export async function draftAttachmentPreview(res: Response, attachment: unknown) {
  let uploads: Upload[];
  try { uploads = readUploads([attachment]); }
  catch (error) { reject(error instanceof Error ? error.message : '첨부 파일을 확인해 주세요.'); }
  if (uploads[0]?.kind !== 'document') reject('미리 볼 문서를 선택해 주세요.');
  const directory = await mkdtemp(resolve(tmpdir(), 'policy-preview-'));
  const controller = new AbortController();
  const abort = () => controller.abort();
  res.once('close', abort);
  try {
    const { documents } = await attachmentInputs(uploads, directory, controller.signal);
    if (!res.destroyed) respond(res, 200, { kind: 'document', ...documents[0] });
  } catch (error) {
    if (!controller.signal.aborted) reject(error instanceof Error ? error.message : '문서를 미리 보지 못했습니다.');
  } finally {
    res.off('close', abort);
    await rm(directory, { recursive: true, force: true });
  }
}
