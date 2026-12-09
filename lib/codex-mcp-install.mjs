import { randomBytes } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { parse } from 'smol-toml';
import { assertPlainDirectories } from './onboard-files.mjs';

const configFile = '.codex/config.toml';
const settings = {
  command: 'node',
  args: ['node_modules/@redbyzan/policy-canvas/scripts/policy-canvas.mjs', 'mcp'],
  env_vars: ['POLICY_CANVAS_MCP_URL'],
};
const assignments = Object.entries(settings).map(([key, value]) => key + ' = ' + JSON.stringify(value));
const entry = ['[mcp_servers.policy_canvas]', ...assignments];

function appendServer(source, config) {
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const separator = source ? (source.endsWith('\n') ? newline : newline + newline) : '';
  const appended = source + separator + entry.join(newline) + newline;
  try { parse(appended); return appended; }
  catch { /* A TOML inline table has to be updated within its braces. */ }

  const inlineEntry = 'policy_canvas = { ' + assignments.join(', ') + ' }';
  const table = /(?:^\uFEFF?|\n)[ \t]*(mcp_servers|"(?:[^"\\\r\n]|\\.)*"|'[^'\r\n]*')[ \t]*=[ \t]*\{/g;
  const servers = config.mcp_servers;
  if (!servers || typeof servers !== 'object' || Array.isArray(servers)) {
    throw new Error(configFile + ' does not contain a valid MCP server table.');
  }
  const hasExistingServers = Object.keys(servers).length > 0;
  servers.policy_canvas = parse(entry.join('\n')).mcp_servers.policy_canvas;
  for (const match of source.matchAll(table)) {
    try { if (!Object.hasOwn(parse(match[1] + ' = {}'), 'mcp_servers')) continue; }
    catch { continue; }
    const tableStart = match.index + match[0].length;
    for (const candidateEnd of source.slice(tableStart).matchAll(/}/g)) {
      const offset = tableStart + candidateEnd.index;
      const before = source.slice(tableStart, offset).trimEnd();
      const comma = hasExistingServers && !before.endsWith(',') ? ', ' : ' ';
      const candidate = source.slice(0, offset) + comma + inlineEntry + ' ' + source.slice(offset);
      // Braces in nested tables or strings cannot produce the expected TOML tree.
      try { if (isDeepStrictEqual(parse(candidate), config)) return candidate; }
      catch { /* Try the next possible table boundary. */ }
    }
  }
  throw new Error(configFile + ' does not allow adding the Policy Canvas server.');
}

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

  const contents = Buffer.from(appendServer(source, config));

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
