import { createHash } from 'node:crypto';
import { chmodSync, cpSync, lstatSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { decodeSnapshot, errorCode, jsonSnapshots, validateKey,
  writeSnapshotFile, type Revisioned, type SnapshotStore } from './snapshots.js';
import { lockStateDirectory } from './lock.js';

const storageDirectory = 'sqlite-storage';
const databaseName = 'canvas.sqlite';
const schemaVersion = 1;

function entry(path: string) {
  return lstatSync(path, { throwIfNoEntry: false });
}

function keysIn(root: string) {
  const keys = ['project-settings.json', 'workspace.json'];
  for (const group of ['projects', 'onboarded-projects']) {
    const folder = resolve(root, group);
    const info = entry(folder);
    if (!info) continue;
    if (!info.isDirectory()) throw new Error('프로젝트 상태 폴더를 확인해 주세요.');
    for (const project of readdirSync(folder).sort()) {
      if (!/^[a-z0-9-]+$/.test(project)) continue;
      const info = entry(resolve(folder, project));
      if (info?.isSymbolicLink()) throw new Error('프로젝트 상태 폴더의 심볼릭 링크를 확인해 주세요.');
      if (info?.isDirectory()) keys.push(group + '/' + project + '/workspace.json');
    }
  }
  return keys;
}

function legacyFiles(root: string) {
  return keysIn(root).flatMap(key => {
    const info = entry(resolve(root, key));
    if (!info) return [];
    if (!info.isFile()) throw new Error('이관할 상태 파일을 확인해 주세요. (' + key + ')');
    const bytes = readFileSync(resolve(root, key));
    const payload = bytes.toString('utf8');
    const snapshot = decodeSnapshot<Revisioned & { projects?: unknown }>(payload, key);
    const { revision } = snapshot;
    if (key === 'project-settings.json' &&
        !Array.isArray(snapshot.projects)) {
      throw new Error('이관할 프로젝트 설정을 읽을 수 없습니다.');
    }
    return [{ key, payload, revision, digest: createHash('sha256').update(bytes).digest('hex') }];
  });
}

function openDatabase(root: string) {
  const folder = resolve(root, storageDirectory);
  if (!entry(folder)?.isDirectory() || !entry(resolve(folder, databaseName))?.isFile()) {
    throw new Error('활성 SQLite 상태 파일을 읽을 수 없습니다.');
  }
  const db = new DatabaseSync(resolve(folder, databaseName));
  try {
    if (db.prepare('PRAGMA user_version').get()?.user_version !== schemaVersion) {
      throw new Error('SQLite 상태 스키마 버전을 확인해 주세요.');
    }
    db.prepare('SELECT path, revision, payload FROM snapshots LIMIT 0');
    db.prepare('SELECT path, digest FROM legacy_files LIMIT 0');
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

function verifyLegacyFiles(root: string, db: DatabaseSync) {
  const recorded = new Map(db.prepare('SELECT path, digest FROM legacy_files').all().map(row => [row.path, row.digest]));
  const files = legacyFiles(root);
  if (files.length !== recorded.size || files.some(({ key, digest }) => recorded.get(key) !== digest)) {
    throw new Error('SQLite 전환 후 기존 JSON 상태가 변경되었습니다. 구버전을 종료하고 SQLite 상태를 별도 폴더로 내보내 비교해 주세요.');
  }
}

export function openSnapshots(root: string): { store: SnapshotStore; close(): void } {
  if (!entry(resolve(root, storageDirectory))) return { store: jsonSnapshots(root), close() {} };
  const db = openDatabase(root);
  try {
    verifyLegacyFiles(root, db);
    const load = db.prepare('SELECT revision, payload FROM snapshots WHERE path = ?');
    const update = db.prepare('UPDATE snapshots SET revision = ?, payload = ? WHERE path = ? AND revision = ?');
    const insert = db.prepare('INSERT INTO snapshots (path, revision, payload) VALUES (?, ?, ?) ON CONFLICT(path) DO NOTHING');
    const store: SnapshotStore = {
      read<T extends Revisioned>(key: string) {
        validateKey(key);
        const row = load.get(key);
        return row && readDatabaseSnapshot<T>(key, row).value;
      },
      save(key, expectedRevision, value) {
        validateKey(key);
        if (!Number.isSafeInteger(value.revision) || value.revision !== expectedRevision + 1) return false;
        const payload = JSON.stringify(value);
        if (update.run(value.revision, payload, key, expectedRevision).changes === 1) return true;
        return expectedRevision === 0 && insert.run(key, value.revision, payload).changes === 1;
      },
    };
    return { store, close: () => db.close() };
  } catch (error) {
    db.close();
    throw error;
  }
}

function readDatabaseSnapshot<T extends Revisioned>(key: string, row: { revision?: unknown; payload?: unknown }) {
  if (typeof row.payload !== 'string') throw new Error('SQLite 상태를 읽을 수 없습니다. (' + key + ')');
  const value = decodeSnapshot<T>(row.payload, key);
  if (value.revision !== row.revision) throw new Error('SQLite 리비전이 일치하지 않습니다. (' + key + ')');
  return { payload: row.payload, value };
}

export function migrateSnapshots(root: string) {
  const unlock = lockStateDirectory(root);
  try {
    const target = resolve(root, storageDirectory);
    if (entry(target)) {
      const state = openSnapshots(root);
      state.close();
      return false;
    }

    const files = legacyFiles(root);
    const staging = mkdtempSync(resolve(root, '.sqlite-migration-'));
    try {
      const path = resolve(staging, databaseName);
      const db = new DatabaseSync(path);
      try {
        chmodSync(path, 0o600);
        db.exec(`
          BEGIN IMMEDIATE;
          CREATE TABLE snapshots (
            path TEXT PRIMARY KEY,
            revision INTEGER NOT NULL CHECK (revision >= 0),
            payload TEXT NOT NULL
          ) STRICT;
          CREATE TABLE legacy_files (path TEXT PRIMARY KEY, digest TEXT NOT NULL) STRICT;
          PRAGMA user_version = ${schemaVersion};
        `);
        const insert = db.prepare('INSERT INTO snapshots VALUES (?, ?, ?)');
        const record = db.prepare('INSERT INTO legacy_files VALUES (?, ?)');
        for (const { key, payload, revision, digest } of files) {
          insert.run(key, revision, payload);
          record.run(key, digest);
        }
        db.exec('COMMIT');
        verifyLegacyFiles(root, db);
        const read = db.prepare('SELECT revision, payload FROM snapshots WHERE path = ?');
        if (db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok' ||
            files.some(({ key, payload, revision }) => {
              const loaded = read.get(key);
              return loaded?.payload !== payload || loaded?.revision !== revision;
            })) throw new Error('이관한 SQLite 데이터가 기존 상태와 일치하지 않습니다.');
      } finally {
        db.close();
      }
      // Publish the directory only after the closed database has been verified.
      renameSync(staging, target);
      return true;
    } finally {
      rmSync(staging, { force: true, recursive: true });
    }
  } finally {
    unlock();
  }
}

export function exportSnapshots(root: string, destination: string) {
  const unlock = lockStateDirectory(root);
  try {
    root = realpathSync(root);
    const target = resolve(realpathSync(dirname(destination)), relative(dirname(destination), destination));
    const local = relative(root, target);
    if (!local || (!isAbsolute(local) && local !== '..' && !local.startsWith('..' + sep)) || entry(target)) {
      throw new Error('기존 상태 폴더 밖의 새 내보내기 경로를 지정해 주세요.');
    }

    const db = openDatabase(root);
    try {
      const staging = mkdtempSync(resolve(dirname(target), '.canvas-export-'));
      try {
        const originals = new Set(keysIn(root));
        cpSync(root, staging, { recursive: true, filter(path) {
          const key = relative(root, path).split(sep).join('/');
          if (key === storageDirectory || key === '.runtime-lock.sqlite' || key.startsWith('.sqlite-migration-') || originals.has(key)) return false;
          if (entry(path)?.isSymbolicLink()) throw new Error('상태 폴더의 심볼릭 링크를 내보낼 수 없습니다.');
          return true;
        } });
        for (const row of db.prepare('SELECT path, revision, payload FROM snapshots ORDER BY path').iterate()) {
          const key = row.path;
          if (typeof key !== 'string') throw new Error('SQLite 상태 경로를 확인해 주세요.');
          const { payload } = readDatabaseSnapshot(key, row);
          writeSnapshotFile(staging, key, payload);
        }
        if (entry(target)) throw new Error('이미 존재하는 내보내기 경로입니다.');
        renameSync(staging, target);
      } finally {
        rmSync(staging, { force: true, recursive: true });
      }
    } finally {
      db.close();
    }
  } catch (error) {
    if (errorCode(error) === 'ENOENT') throw new Error('내보내기 경로의 상위 폴더를 확인해 주세요.');
    throw error;
  } finally {
    unlock();
  }
}
