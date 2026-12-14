import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, mkdirSync, openSync, readdirSync, readSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { screenshotLimit } from '../../../lib/policy-context.mjs';

// Per-project evidence store for the screenshots a Canvas AI answer actually cited. Names are content hashes, files are
// never evicted while a saved citation references them, and the file count (including temporary files) is capped.
export const screenshotSlots = 64;
const finalName = /^[a-f0-9]{64}\.jpg$/;
const temporaryName = /^\.tmp-[a-f0-9]{32}$/;
const shaPattern = /^[a-f0-9]{64}$/;
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const isJpeg = (bytes: Buffer) => bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8 &&
  bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9;

export type ScreenshotSave = { status: 'saved'; created: boolean } | { status: 'unavailable'; reason: 'capacity' | 'storage' };

export function createScreenshotStore(stateDirectory: string, slots = screenshotSlots) {
  const directory = resolve(stateDirectory, 'dialogue-screenshots');
  const entries = () => { try { return readdirSync(directory).filter(name => finalName.test(name) || temporaryName.test(name)); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []; throw error; } };
  const exists = (sha: string) => { try { return statSync(resolve(directory, sha + '.jpg')).isFile(); } catch { return false; } };
  return {
    directory,
    // Synchronous on purpose: the caller commits history right after, in the same turn of the event loop.
    save(bytes: Buffer, sha: string, length: number): ScreenshotSave {
      try {
        if (!shaPattern.test(sha) || bytes.length !== length || bytes.length > screenshotLimit || !isJpeg(bytes) || sha256(bytes) !== sha) {
          return { status: 'unavailable', reason: 'storage' };
        }
        mkdirSync(directory, { recursive: true, mode: 0o700 });
        if (exists(sha)) return { status: 'saved', created: false };
        if (entries().length >= slots) return { status: 'unavailable', reason: 'capacity' };
        const temporary = resolve(directory, '.tmp-' + sha.slice(0, 16) + sha.slice(0, 16));
        try {
          writeFileSync(temporary, bytes, { mode: 0o600, flag: 'w' });
          renameSync(temporary, resolve(directory, sha + '.jpg'));
        } catch (error) { rmSync(temporary, { force: true }); throw error; }
        return { status: 'saved', created: true };
      } catch { return { status: 'unavailable', reason: 'storage' }; }
    },
    remove(sha: string) { if (shaPattern.test(sha)) rmSync(resolve(directory, sha + '.jpg'), { force: true }); },
    // Reads exactly the recorded length and re-verifies the hash; the path never comes from a request.
    read(sha: string, length: number): Buffer | undefined {
      if (!shaPattern.test(sha) || !Number.isInteger(length) || length <= 0 || length > screenshotLimit) return;
      let descriptor: number | undefined;
      try {
        descriptor = openSync(resolve(directory, sha + '.jpg'), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
        const stat = fstatSync(descriptor);
        if (!stat.isFile() || stat.size !== length) return;
        const bytes = Buffer.alloc(length);
        let offset = 0;
        while (offset < length) {
          const count = readSync(descriptor, bytes, offset, length - offset, offset);
          if (!count) return;
          offset += count;
        }
        return isJpeg(bytes) && sha256(bytes) === sha ? bytes : undefined;
      } catch { return; }
      finally { if (descriptor !== undefined) closeSync(descriptor); }
    },
    // Removes only safe-named files that no saved history references. Files younger than `graceMs` are left alone.
    sweep(referenced: Set<string>, graceMs: number) {
      try {
        for (const name of entries()) {
          if (finalName.test(name) && referenced.has(name.slice(0, 64))) continue;
          const path = resolve(directory, name);
          try { if (Date.now() - Math.floor(statSync(path).mtimeMs) >= graceMs) rmSync(path, { force: true }); } catch { /* left for the next sweep */ }
        }
      } catch { /* optional evidence cleanup never blocks the workspace */ }
    },
  };
}

// Every saved web citation in any persisted branch (screens, conversations, archives, restorable histories).
export function referencedScreenshots(value: unknown, found = new Set<string>(), depth = 0): Set<string> {
  if (!value || typeof value !== 'object' || depth > 40) return found;
  if (Array.isArray(value)) { for (const item of value) referencedScreenshots(item, found, depth + 1); return found; }
  const record = value as Record<string, unknown>;
  const preview = record.preview as Record<string, unknown> | undefined;
  if (record.kind === 'web' && preview?.status === 'saved' && typeof preview.sha256 === 'string' && shaPattern.test(preview.sha256)) {
    found.add(preview.sha256);
  }
  for (const item of Object.values(record)) referencedScreenshots(item, found, depth + 1);
  return found;
}
