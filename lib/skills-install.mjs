import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { assertPlainDirectories, reject } from './onboard-files.mjs';

const skillFiles = ['SKILL.md', 'references/onboarding.md', 'references/policy-workflow.md'];
const skillRoot = new URL('../skills/policy-canvas/', import.meta.url);
const skillTargets = ['.agents/skills/policy-canvas', '.claude/skills/policy-canvas'];

export function installSkills(root) {
  const packaged = skillFiles.map(name => ({ name, body: readFileSync(new URL(name, skillRoot)) }));
  const plan = skillTargets.map(target => {
    const files = packaged.map(({ name, body }) => {
      const relative = target + '/' + name;
      assertPlainDirectories(root, relative.split('/').slice(0, -1));
      const path = resolve(root, relative);
      const info = lstatSync(path, { throwIfNoEntry: false });
      if (!info) return { path, body };
      if (!info.isFile() || info.size !== body.length || !readFileSync(path).equals(body)) {
        reject(relative + '에 기존 파일이 있습니다. 사용자가 수정한 스킬은 덮어쓰지 않습니다.');
      }
      return null;
    }).filter(Boolean);
    return { target, files };
  });
  for (const { files } of plan) {
    for (const { path, body } of files) {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, body, { flag: 'wx' });
    }
  }
  return plan.map(({ target, files }) => ({ target, action: files.length ? 'write' : 'same' }));
}
