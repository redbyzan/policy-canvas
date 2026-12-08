import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { assertPlainDirectories, reject } from './onboard-files.mjs';

const skillFiles = ['SKILL.md', 'references/onboarding.md', 'references/policy-workflow.md', 'references/agent-review.md'];
const skillRoot = new URL('../skills/policy-canvas/', import.meta.url);
const skillTargets = ['.agents/skills/policy-canvas', '.claude/skills/policy-canvas'];
const manifestName = '.policy-canvas-install.json';
const legacyDigests = { 'SKILL.md': '7e570e40635768dfe6ec915f52c35d8ec7d7cf7ccc1a1ee9c9e58631093dff8d' };
const digest = body => createHash('sha256').update(body).digest('hex');

function conflict(relative) {
  reject(relative + '에 기존 파일이 있습니다. 사용자가 수정한 스킬은 덮어쓰지 않습니다.');
}

function installedFile(root, target, name) {
  const relative = target + '/' + name;
  assertPlainDirectories(root, relative.split('/').slice(0, -1));
  const path = resolve(root, relative);
  const info = lstatSync(path, { throwIfNoEntry: false });
  if (info && !info.isFile()) conflict(relative);
  return { path, relative, previous: info ? readFileSync(path) : null };
}

function writeInstalled({ path, body, previous, relative }) {
  mkdirSync(dirname(path), { recursive: true });
  if (!previous) {
    writeFileSync(path, body, { flag: 'wx' });
    return;
  }
  const temporary = path + '.' + process.pid + '.tmp';
  writeFileSync(temporary, body, { flag: 'wx' });
  try {
    if (!lstatSync(path).isFile() || !readFileSync(path).equals(previous)) conflict(relative);
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
}

export function installSkills(root) {
  const packaged = skillFiles.map(name => ({ name, body: readFileSync(new URL(name, skillRoot)) }));
  const manifestBody = Buffer.from(JSON.stringify(Object.fromEntries(packaged.map(({ name, body }) => [name, digest(body)])), null, 2) + '\n');
  const plan = skillTargets.map(target => {
    const manifest = installedFile(root, target, manifestName);
    let owned = {};
    if (manifest.previous) {
      try {
        owned = JSON.parse(manifest.previous);
        if (!owned || typeof owned !== 'object' || Array.isArray(owned)) conflict(manifest.relative);
      } catch {
        conflict(manifest.relative);
      }
    }
    const files = packaged.map(({ name, body }) => {
      const file = installedFile(root, target, name);
      if (file.previous?.equals(body)) return null;
      if (file.previous && ![owned[name], legacyDigests[name]].includes(digest(file.previous))) conflict(file.relative);
      return { ...file, body };
    }).filter(Boolean);
    if (!manifest.previous?.equals(manifestBody)) files.push({ ...manifest, body: manifestBody });
    return { target, files };
  });
  for (const { files } of plan) {
    for (const file of files) writeInstalled(file);
  }
  return plan.map(({ target, files }) => ({ target, action: files.length ? 'write' : 'same' }));
}
