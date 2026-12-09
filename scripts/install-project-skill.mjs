import { existsSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { installSkills } from '../lib/skills-install.mjs';
import { installCodexMcp } from '../lib/codex-mcp-install.mjs';

const prefix = process.env.npm_config_local_prefix || process.env.INIT_CWD;
const initialDirectory = process.env.INIT_CWD;
const localInstall = ['install', 'ci', 'update', 'rebuild'].includes(process.env.npm_command) &&
  process.env.npm_config_global !== 'true';

async function setupMode() {
  const setup = process.env.POLICY_CANVAS_SETUP;
  if (setup !== undefined) return setup === '1' ? 'all' : null;
  const choice = process.env.POLICY_CANVAS_INSTALL_SKILL;
  if (choice !== undefined) return choice === '1' ? 'skills' : null;
  if (process.env.CI || !process.stdin.isTTY || !process.stdout.isTTY) return null;
  const input = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await input.question('Set up Policy Canvas skills and the Codex MCP server in this project? [y/N] ');
    return /^(?:y|yes)$/i.test(answer.trim()) ? 'all' : null;
  } catch {
    return null;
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
      !startedIn.startsWith('..' + sep) && !startedIn.split(sep).includes('node_modules')) {
    const mode = await setupMode();
    if (mode) {
      try {
        installSkills(root);
        process.stdout.write('Policy Canvas skill is ready for Codex and Claude Code.\n');
      } catch (error) {
        process.stderr.write('Policy Canvas: ' + error.message + '\n' +
          'Review the project skill files and then run npm exec -- policy-canvas skills install.\n');
      }
    }
    if (mode === 'all') {
      try {
        const result = installCodexMcp(root);
        const status = result === 'existing' ? 'Existing Policy Canvas MCP entry preserved.' : 'Policy Canvas MCP registered in .codex/config.toml.';
        process.stdout.write(status + '\n' + 'Reload MCP in Codex if the project is already open.\n');
      } catch (error) {
        process.stderr.write('Policy Canvas MCP: ' + error.message + '\n' +
          'Review .codex/config.toml and run npm rebuild --foreground-scripts @redbyzan/policy-canvas.\n');
      }
    }
  }
}
