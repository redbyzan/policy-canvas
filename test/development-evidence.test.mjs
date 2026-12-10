import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { prepareEvidence, readEvidence, storeEvidence } from '../apps/api/dist/development-evidence.js';

test('개발 검수 자료는 승인된 로컬 경로의 사본만 첨부한다', t => {
  const working = mkdtempSync(join(tmpdir(), 'policy-canvas-evidence-'));
  t.after(() => rmSync(working, { force: true, recursive: true }));
  const product = join(working, 'product');
  mkdirSync(product);
  const report = join(product, '검수보고.html');
  const outside = join(working, 'outside.html');
  const html = '<!doctype html><h1>검수 완료</h1>';
  writeFileSync(report, html);
  writeFileSync(outside, '<h1>다른 프로젝트</h1>');
  symlinkSync(outside, join(product, 'alias.html'));
  assert.throws(() => prepareEvidence({ path: '../outside.html' }, product), /프로젝트 안/);
  assert.throws(() => prepareEvidence({ path: 'alias.html' }, product), /프로젝트 안/);

  const local = prepareEvidence({ path: '검수보고.html' }, product);
  const fromUrl = prepareEvidence({ path: pathToFileURL(report).href }, product);
  assert.equal(local.item.name, '검수보고.html');
  assert.equal(local.item.mime, 'text/html');
  assert.deepEqual(local, fromUrl);
  const stored = join(working, 'evidence');
  storeEvidence(stored, local.item.id, local.bytes);
  writeFileSync(report, '<h1>이후 수정한 원본</h1>');
  assert.equal(readEvidence(stored, local.item.id).toString(), html);

  const file = { name: '화면.png', data: Buffer.from(html).toString('base64') };
  assert.throws(() => prepareEvidence({ file }, product), /이미지 내용/);
  assert.throws(() => prepareEvidence({ path: report, file }, product), /중 하나/);
});
