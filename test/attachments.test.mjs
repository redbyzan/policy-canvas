import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { attachmentInputs, readUploads } from '../lib/attachments.mjs';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/TsAAAAASUVORK5CYII=';
const text = Buffer.from('문서 검수 코드 DOC47').toString('base64');

test('첨부 이미지는 Codex 이미지 입력으로 준비하고 텍스트 문서에는 원문을 전달한다', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'policy-attachments-test-'));
  try {
    const uploads = readUploads([{ name: '검수.png', data: png }, { name: '정책.txt', data: text }]);
    const { images, documents } = await attachmentInputs(uploads, directory);
    const path = join(directory, 'attachment-0.png');
    assert.deepEqual(images, [{ type: 'localImage', path }]);
    assert.equal((await readFile(path)).toString('base64'), png);
    assert.deepEqual(documents, [{ name: '정책.txt', text: '문서 검수 코드 DOC47', truncated: false }]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('첨부 파일 개수와 형식을 확인하고 표시 이름을 경로로 받아들이지 않는다', () => {
  assert.throws(() => readUploads([{ name: '../공유.txt', data: text }]), /이름과 형식/);
  assert.throws(() => readUploads([{ name: '그림.png', data: text }]), /확장자와 일치/);
  assert.throws(() => readUploads([{ name: '정책.txt', data: text + '!' }]), /잘못된 파일/);
  assert.throws(() => readUploads(Array(5).fill({ name: '그림.png', data: png })), /최대 4개/);
});
