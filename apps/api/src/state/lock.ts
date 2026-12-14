import { closeSync, mkdirSync, openSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { errorCode } from './snapshots.js';

export function lockStateDirectory(root: string) {
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const path = resolve(root, '.runtime-lock.sqlite');
  closeSync(openSync(path, 'a', 0o600));
  const lock = new DatabaseSync(path);
  try {
    // A separate database holds an OS-managed write lock for the entire run.
    // The kernel releases it when the process exits, including an interrupted run.
    lock.exec('BEGIN IMMEDIATE');
  } catch (error) {
    lock.close();
    if (errorCode(error) === 'ERR_SQLITE_ERROR' && error instanceof Error &&
        'errcode' in error && typeof error.errcode === 'number' && (error.errcode & 255) === 5) {
      throw new Error('같은 상태 폴더를 사용 중입니다. 실행 중인 Policy Canvas를 먼저 종료해 주세요.');
    }
    throw error;
  }
  return () => lock.close();
}
