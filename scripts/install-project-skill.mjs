import { existsSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { installSkills } from '../lib/skills-install.mjs';

const prefix = process.env.npm_config_local_prefix || process.env.INIT_CWD;
const initialDirectory = process.env.INIT_CWD;
const localInstall = ['install', 'ci', 'update', 'rebuild'].includes(process.env.npm_command) &&
  process.env.npm_config_global !== 'true';

async function approved() {
  const choice = process.env.POLICY_CANVAS_INSTALL_SKILL;
  if (choice !== undefined) return choice === '1';
  if (process.env.CI || !process.stdin.isTTY || !process.stdout.isTTY) return false;
  const input = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await input.question('Install the Policy Canvas skill for Codex and Claude Code in this project? [y/N] ');
    return /^(?:y|yes)$/i.test(answer.trim());
  } catch {
    return false;
  } finally {
    input.close();
  }
}

if (localInstall && prefix && initialDirectory && existsSync(resolve(prefix, 'package.json'))) {
  const root = realpathSync(prefix);
  const installed = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
  const packagePath = resolve(root, 'node_modules/@redbyzan/policy-canvas');
  const startedIn = relative(root, realpathSync(initialDirectory));
  if (installed === packagePath && !isAbsolute(startedIn) && startedIn !== '..' &&
      !startedIn.startsWith('..' + sep) && !startedIn.split(sep).includes('node_modules') && await approved()) {
    try {
      installSkills(root);
      process.stdout.write('Policy Canvas skill is ready for Codex and Claude Code.\n');
    } catch (error) {
      process.stderr.write('Policy Canvas: ' + error.message + '\n' +
        'Review the project skill files and then run npm exec -- policy-canvas skills install.\n');
    }
  }
}
