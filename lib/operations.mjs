import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { isAbsolute, basename } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { AstBuilder, GherkinClassicTokenMatcher, Parser, compile } from '@cucumber/gherkin';
import { IdGenerator } from '@cucumber/messages';
import { hash } from './policy.mjs';

// Registered tool/API operations come from a machine-local trusted registry file
// (POLICY_CANVAS_OPERATION_REGISTRY). Only the administrator edits that file; the
// server treats it as configuration, never as request input.
export const protocols = ['mcp', 'http'];
const idPattern = /^[a-z0-9][a-z0-9.-]{0,99}$/i;
const scriptPattern = /^[a-z0-9][a-z0-9:_-]{0,99}$/i;
const revisionPattern = /^[0-9a-f]{40}$/;
const probeTimeoutMs = 60_000;
const probeOutputLimit = 2 * 1024 * 1024;
const credentialPattern = /file:\/\/|(?:\/Users\/|\/home\/|[A-Z]:\\Users\\)|(?:github_pat_|gh[opusr]_)[A-Za-z0-9_]{16,}|\bBearer\s+[A-Za-z0-9+_.\/-]{16,}/i;

export class OperationConfigError extends Error {
  constructor(message) { super(message); }
}

function text(value, maximum, label) {
  if (typeof value !== 'string' || !value.trim() || value.length > maximum ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) {
    throw new OperationConfigError('등록된 도구/API의 ' + label + '을 확인해 주세요.');
  }
  return value.trim();
}

export function parseOperationFeature(source) {
  const ids = IdGenerator.incrementing();
  const parser = new Parser(new AstBuilder(ids), new GherkinClassicTokenMatcher());
  const pickles = compile(parser.parse(source), 'operation.feature', ids);
  if (!pickles.length || pickles.some(pickle => !pickle.steps.length)) throw new Error('Gherkin 시나리오를 확인해 주세요.');
  return pickles.length;
}

function entryFrom(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new OperationConfigError('도구/API 등록 형식을 확인해 주세요.');
  }
  const id = text(raw.id, 100, 'ID');
  if (!idPattern.test(id)) throw new OperationConfigError('도구/API의 ID를 확인해 주세요.');
  const policyId = raw.policyId === undefined ? id : text(raw.policyId, 100, '정책 ID');
  if (!idPattern.test(policyId)) throw new OperationConfigError('도구/API의 정책 ID를 확인해 주세요.');
  const protocol = raw.protocol;
  if (!protocols.includes(protocol)) throw new OperationConfigError('도구/API의 프로토콜을 확인해 주세요.');
  const operation = text(raw.operation, 200, '연산 이름');
  const directory = raw.directory;
  if (typeof directory !== 'string' || !isAbsolute(directory) || directory.includes('\0') || directory.length > 4096) {
    throw new OperationConfigError('도구/API의 실행 디렉터리를 절대 경로로 등록해 주세요.');
  }
  const script = raw.script;
  if (typeof script !== 'string' || !scriptPattern.test(script)) {
    throw new OperationConfigError('도구/API의 실행 스크립트 이름을 확인해 주세요.');
  }
  const feature = raw.feature;
  if (typeof feature !== 'string' || !feature.trim() || feature.length > 20000) {
    throw new OperationConfigError('도구/API의 정책 원문을 확인해 주세요.');
  }
  parseOperationFeature(feature);
  if (raw.expected === undefined) throw new OperationConfigError('도구/API의 기대 결과를 확인해 주세요.');
  const descriptor = raw.descriptor === undefined ? undefined : text(raw.descriptor, 2000, '설명');
  const title = text(raw.title, 120, '제목');
  return { id, policyId, title, protocol, operation, directory, script, feature,
    expected: raw.expected, ...(descriptor !== undefined ? { descriptor } : {}) };
}

// Registry shape: { "<project-id>": [ { id, policyId?, title, protocol, operation,
// directory, script, feature, expected, descriptor? }, ... ] }
export function loadOperationRegistry(file) {
  if (!file) return new Map();
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new OperationConfigError('도구/API 등록부 파일을 읽지 못했습니다: ' + (error instanceof Error ? error.code : 'unknown'));
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new OperationConfigError('도구/API 등록부에는 프로젝트별 목록이 필요합니다.');
  }
  const registry = new Map();
  for (const [projectId, entries] of Object.entries(parsed)) {
    if (!idPattern.test(projectId) || !Array.isArray(entries) || !entries.length || entries.length > 50) {
      throw new OperationConfigError('도구/API 등록부의 프로젝트 항목을 확인해 주세요.');
    }
    const seen = new Set();
    const list = entries.map(entryFrom);
    for (const entry of list) {
      if (seen.has(entry.id)) throw new OperationConfigError('도구/API의 ID가 중복됩니다.');
      seen.add(entry.id);
    }
    registry.set(projectId, list);
  }
  return registry;
}

export function projectOperations(registry, projectId) {
  return registry?.get(projectId) ?? [];
}

export function operationView(entry) {
  return {
    id: entry.id,
    policyId: entry.policyId,
    title: entry.title,
    protocol: entry.protocol,
    operation: entry.operation,
    script: entry.script,
    directory: basename(entry.directory),
    feature: entry.feature,
    expected: entry.expected,
    ...(entry.descriptor !== undefined ? { descriptor: entry.descriptor } : {}),
  };
}

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonicalJson(value[key])).join(',') + '}';
}

// The approved snapshot binds the policy ID, the original Gherkin digest and the
// expected contract. Any change to one of them produces a new version and
// invalidates a recorded verification review.
export function operationVersion(entry, digest) {
  const { id, policyId, protocol, operation, directory, script, expected } = entry;
  return hash(JSON.stringify([id, policyId, protocol, operation, directory, script, digest, canonicalJson(expected)]));
}

export function leaksCredentials(...values) {
  return credentialPattern.test(values.join('\n'));
}

export function operationProbeEnv() {
  const env = {};
  for (const key of ['PATH', 'HOME', 'TMPDIR', 'LANG', 'LC_ALL']) {
    if (typeof process.env[key] === 'string' && process.env[key]) env[key] = process.env[key];
  }
  return env;
}

// Executes only the explicitly registered npm script from the registered
// developer-controlled directory. The script name is validated against a strict
// allowlist, no request arguments are forwarded, output and runtime are bounded,
// and the process never runs through a shell so no interpolation is possible.
export function runOperationProbe(entry) {
  return new Promise((resolve, reject) => {
    const child = spawn('npm', ['run', '--silent', entry.script], {
      cwd: entry.directory,
      env: operationProbeEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: probeTimeoutMs,
      killSignal: 'SIGKILL',
    });
    let stdout = '';
    let failed = false;
    child.stdout.setEncoding('utf8').on('data', part => {
      if (stdout.length + part.length > probeOutputLimit) {
        failed = true;
        child.kill('SIGKILL');
        return;
      }
      stdout += part;
    });
    child.stderr.setEncoding('utf8').on('data', () => { /* Probe logs are never surfaced. */ });
    child.on('error', () => reject(new Error('등록된 검증 스크립트를 실행하지 못했습니다.')));
    child.on('close', code => {
      if (failed) return reject(new Error('검증 스크립트 출력이 허용 범위를 넘었습니다.'));
      if (code !== 0) return reject(new Error('검증 스크립트가 실패했습니다. 등록부의 스크립트를 확인해 주세요.'));
      let result;
      try { result = JSON.parse(stdout); } catch { return reject(new Error('검증 스크립트가 단일 JSON을 출력하지 않았습니다.')); }
      const { revision, observed } = result ?? {};
      if (typeof revision !== 'string' || !revisionPattern.test(revision) || observed === undefined) {
        return reject(new Error('검증 결과의 revision과 observed 형식을 확인해 주세요.'));
      }
      resolve({ revision, observed });
    });
  });
}

export function observeMatches(observed, expected) {
  return isDeepStrictEqual(observed, expected);
}
