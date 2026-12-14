import { randomBytes } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'smol-toml';
import { assertPlainDirectories } from './onboard-files.mjs';

const configFile = '.codex/config.toml';
const entry = '[mcp_servers.policy_canvas]\n' +
  'command = "node"\n' +
  'args = ["node_modules/@redbyzan/policy-canvas/scripts/policy-canvas.mjs", "mcp"]\n' +
  'env_vars = ["POLICY_CANVAS_MCP_URL"]';

export function installCodexMcp(root) {
  assertPlainDirectories(root, ['.codex']);
  const path = resolve(root, configFile);
  const info = lstatSync(path, { throwIfNoEntry: false });
  if (info && !info.isFile()) throw new Error(configFile + ' must be a regular file.');
  const original = info ? readFileSync(path) : null;
  const source = original?.toString('utf8') ?? '';
  let config;
  try { config = parse(source); }
  catch { throw new Error(configFile + ' contains invalid TOML.'); }
  if (config.mcp_servers && Object.hasOwn(config.mcp_servers, 'policy_canvas')) return 'existing';

  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const separator = source ? (source.endsWith('\n') ? newline : newline + newline) : '';
  const addition = separator + entry.replaceAll('\n', newline) + newline;
  const contents = Buffer.concat([original ?? Buffer.alloc(0), Buffer.from(addition)]);
  try { parse(contents.toString('utf8')); }
  catch { throw new Error(configFile + ' does not allow appending the Policy Canvas server table.'); }

  mkdirSync(resolve(root, '.codex'), { recursive: true });
  assertPlainDirectories(root, ['.codex']);
  if (!original) {
    writeFileSync(path, contents, { flag: 'wx', mode: 0o644 });
    return 'written';
  }

  const temporary = path + '.' + randomBytes(8).toString('hex') + '.tmp';
  writeFileSync(temporary, contents, { flag: 'wx', mode: info.mode & 0o777 });
  try {
    if (!lstatSync(path).isFile() || !readFileSync(path).equals(original)) {
      throw new Error(configFile + ' changed during installation.');
    }
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
  return 'written';
}
