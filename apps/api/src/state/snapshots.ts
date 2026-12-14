import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';

export interface Revisioned {
  revision: number;
}

export interface SnapshotStore {
  read<T extends Revisioned>(key: string): T | undefined;
  save<T extends Revisioned>(key: string, expectedRevision: number, value: T): boolean;
}

export function errorCode(error: unknown) {
  return error instanceof Error && 'code' in error ? error.code : undefined;
}

export function snapshotKey(root: string, file: string) {
  const key = relative(root, file).split(sep).join('/');
  validateKey(key);
  return key;
}

export function validateKey(key: string) {
  if (isAbsolute(key) || !/^(?:project-settings\.json|(?:(?:projects|onboarded-projects)\/[a-z0-9-]+\/)?workspace\.json)$/.test(key)) {
    throw new Error('상태 파일 경로를 확인해 주세요.');
  }
}

export function decodeSnapshot<T extends Revisioned>(text: string, key: string): T {
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== 'object' || !('revision' in value) ||
      typeof value.revision !== 'number' || !Number.isSafeInteger(value.revision) || value.revision < 0) {
    throw new Error('상태 파일의 리비전을 확인해 주세요. (' + key + ')');
  }
  return value as T;
}

export function readSnapshotFile(root: string, key: string) {
  validateKey(key);
  try {
    return readFileSync(resolve(root, key), 'utf8');
  } catch (error) {
    if (errorCode(error) !== 'ENOENT') throw error;
    return undefined;
  }
}

export function writeSnapshotFile(root: string, key: string, text: string) {
  validateKey(key);
  const path = resolve(root, key);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = path + '.' + randomUUID() + '.next';
  try {
    writeFileSync(temporary, text, { mode: 0o600, flag: 'wx' });
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
}

export function jsonSnapshots(root: string): SnapshotStore {
  function read<T extends Revisioned>(key: string): T | undefined {
    const text = readSnapshotFile(root, key);
    return text === undefined ? undefined : decodeSnapshot<T>(text, key);
  }
  return {
    read,
    save(key, expectedRevision, value) {
      if ((read(key)?.revision ?? 0) !== expectedRevision || !Number.isSafeInteger(value.revision) || value.revision !== expectedRevision + 1) return false;
      writeSnapshotFile(root, key, JSON.stringify(value, null, 2));
      return true;
    },
  };
}
