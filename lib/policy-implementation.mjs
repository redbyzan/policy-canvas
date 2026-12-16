import { mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { execFile, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { hash } from './policy.mjs';
import { policyDeclarations, policyDocument } from './policy-document.mjs';

const registryFile = 'policies/implementations.json';
const receiptFile = '.policy-canvas/implementation-receipts.json';
const cucumberFile = '.policy-canvas/cucumber-receipts.json';
const completionFile = '.policy-canvas/implementation-completions.json';
const runFile = fileURLToPath(new URL('./policy-cucumber-worker.mjs', import.meta.url));
const exec = promisify(execFile);
const runs = new Set();
const digestPattern = /^[a-f0-9]{64}$/;
const sourceExtensions = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.css', '.html', '.py', '.go', '.rs', '.java', '.kt', '.swift', '.vue', '.svelte', '.rb', '.cs']);
const cucumberSharedInputs = Symbol('cucumberSharedInputs');
const maxSharedCucumberInputs = 80;
const runScope = 'declaration-v1';
const relativeFile = /^[^\u0000-\u001f\\]+$/;
const globCharacters = /[*?[\]{}!]/;

function projectFile(root, path, code = true) {
  if (typeof path !== 'string' || path.length > 300 || !relativeFile.test(path) || isAbsolute(path) ||
      path.split('/').some(part => !part || part === '..' || part.startsWith('.')) ||
      (code && !sourceExtensions.has(extname(path)))) return;
  try {
    const target = realpathSync(resolve(root, path));
    const local = relative(realpathSync(root), target);
    if (isAbsolute(local) || local.split(sep).some(part => part === '..' || part.startsWith('.'))) return;
    const stat = statSync(target);
    if (!stat.isFile() || stat.size > 1024 * 1024) return;
    const text = readFileSync(target, 'utf8');
    if (text.includes('\0')) return;
    return { text, sha256: hash(text), target };
  } catch {
    return;
  }
}

function json(path) {
  try {
    if (statSync(path).size <= 1024 * 1024) return JSON.parse(readFileSync(path, 'utf8'));
  } catch { /* Missing or invalid evidence remains unverified. */ }
}

function readEvidence(path, writable = false) {
  try {
    const report = JSON.parse(readFileSync(path, 'utf8'));
    if (!report?.projects || typeof report.projects !== 'object' || Array.isArray(report.projects)) throw new Error('Invalid evidence');
    return report;
  } catch (error) {
    if (writable && error.code !== 'ENOENT') throw new Error('기존 제품 테스트 기록을 읽지 못했습니다. 기록 파일을 확인해 주세요.');
    return { version: 1, projects: {} };
  }
}

function mappings(root, project) {
  const config = projectFile(root, registryFile, false);
  const data = config && JSON.parse(config.text);
  if (!data || data.version !== 1 || !Array.isArray(data.projects?.[project])) return [];
  return data.projects[project].filter(entry => typeof entry?.policySha256 === 'string' &&
    digestPattern.test(entry.policySha256) && typeof entry.scenario === 'string' && typeof entry.policyFile === 'string' &&
    Array.isArray(entry.implementation) && entry.implementation.length && entry.implementation.length <= 12 &&
    Array.isArray(entry.checks) && entry.checks.length <= 8).map(entry => {
    const group = entry.cucumber?.inputGroup;
    if (group === undefined) return entry;
    const groups = data.cucumberInputGroups;
    const inputs = typeof group === 'string' && groups && Object.hasOwn(groups, group) ? groups[group] : null;
    return { ...entry, [cucumberSharedInputs]: inputs };
  });
}

function implementationChecks(root, checks) {
  return checks.map(check => {
    const file = projectFile(root, check?.path);
    return file && typeof check.test === 'string' && check.test.length > 0 && check.test.length <= 250
      ? { path: check.path, test: check.test, sha256: file.sha256, target: file.target } : null;
  });
}

function implementationFiles(root, entry) {
  return {
    implementation: entry.implementation.map(ref => {
      const file = projectFile(root, ref?.path);
      if (!file || typeof ref.anchor !== 'string' || !ref.anchor || !Number.isInteger(ref.lines) || ref.lines < 1 || ref.lines > 60) return null;
      const lines = file.text.split(/\r?\n/);
      const first = lines.findIndex(line => line.includes(ref.anchor));
      if (first < 0 || lines.findIndex((line, index) => index > first && line.includes(ref.anchor)) >= 0) return null;
      return { path: ref.path, line: first + 1, excerpt: lines.slice(first, first + ref.lines).join('\n'),
        sha256: file.sha256, description: typeof ref.description === 'string' ? ref.description : '' };
    }),
    checks: implementationChecks(root, entry.checks),
  };
}

function fingerprint(entry, files) {
  if ([...files.implementation, ...files.checks].includes(null)) return null;
  return hash(JSON.stringify([entry, files.implementation.map(file => file.sha256), files.checks.map(file => file.sha256)]));
}

function scenarioNames(source) {
  return (policyDocument(source)?.sections ?? []).flatMap(section => section.kind === 'rule' ? section.sections : [section])
    .filter(section => section.kind === 'scenario').map(section => section.title);
}

function cucumberConfiguration(root, entry, version) {
  if (!version || !Array.isArray(entry.cucumber?.support) || !entry.cucumber.support.length || entry.cucumber.support.length > 12) return;
  const inputs = entry.cucumber.inputs ?? [];
  const sharedInputs = entry[cucumberSharedInputs];
  if (!Array.isArray(inputs) || inputs.length > 20 ||
      (sharedInputs !== undefined && (!Array.isArray(sharedInputs) || sharedInputs.length > maxSharedCucumberInputs))) return;
  const feature = entry.policyFile.endsWith('.feature') && projectFile(root, entry.policyFile, false);
  const support = entry.cucumber.support.map(path => projectFile(root, path));
  const dependencies = [...inputs, ...(sharedInputs ?? [])].map(path => projectFile(root, path));
  if (!feature || feature.sha256 !== entry.policySha256 || [...support, ...dependencies].some(file => !file) ||
      [feature, ...support].some(file => globCharacters.test(file.target))) return;
  return { feature: feature.target, support: support.map(file => file.target),
    version: hash(JSON.stringify([version, ...support.map(file => file.sha256), ...dependencies.map(file => file.sha256)])) };
}

export const policySource = source => source.match(/^\x60\x60\x60(?:gherkin|feature)[^\S\n]*\r?\n([\s\S]*?)^\x60\x60\x60\s*$/m)?.[1] ?? source;

async function sourceChange(root, base, ref) {
  if (!/^[a-f0-9]{40}$/.test(base ?? '')) return;
  const options = { cwd: root, encoding: 'utf8', timeout: 2000, maxBuffer: 256 * 1024 };
  try {
    const { stdout: diff } = await exec('git', [
      '--literal-pathspecs', 'diff', '--no-ext-diff', '--no-textconv', base + '^{commit}', '--', ref.path,
    ], options);
    if (diff) return { kind: /^new file mode/m.test(diff) ? 'added' : 'modified',
      diff: diff.slice(0, 14_000), truncated: diff.length > 14_000 };
    const { stdout: tracked } = await exec('git', ['--literal-pathspecs', 'ls-files', '--', ref.path], options);
    if (tracked) return;
    const source = projectFile(root, ref.path)?.text;
    if (source) return { kind: 'added', diff: source.slice(0, 14_000).split('\n').map(line => '+' + line).join('\n'),
      truncated: source.length > 14_000 };
  } catch { /* A missing baseline or unavailable Git leaves the source excerpt usable. */ }
}

// Read-only test hints for an approved policy: only registry entries bound to the exact policy text
// and scenario name, with safe repo-relative refs and an explicitly registered npm script. Anything
// missing, stale or unsupported is omitted. Nothing here is executed or counted as a passing result.
export function verificationTargets(root, project, source) {
  if (!root || typeof source !== 'string' || !source) return [];
  try {
    const gherkin = policySource(source);
    const digest = hash(gherkin);
    const names = new Set(scenarioNames(gherkin));
    const scripts = json(resolve(root, 'package.json'))?.scripts;
    const config = json(resolve(root, '.policy-canvas/config.json'));
    const bindings = config?.version === 1 ? config.scenarioBindings : undefined;
    const targets = [];
    for (const entry of mappings(root, project)) {
      if (entry.policySha256 !== digest || !names.has(entry.scenario)) continue;
      const file = projectFile(root, entry.policyFile, false);
      if (!file || hash(policySource(file.text)) !== digest) continue;
      const isFeature = entry.policyFile.endsWith('.feature') && file.sha256 === digest;
      const bound = isFeature ? bindings?.[entry.policyFile + '::' + entry.scenario] : undefined;
      const npmScript = typeof bound === 'string' && bound.trim() && !bound.startsWith('-') &&
        scripts && Object.hasOwn(scripts, bound) && typeof scripts[bound] === 'string' ? bound : undefined;
      const known = implementationChecks(root, entry.checks).filter(Boolean).map(({ path, test }) => ({ path, test }));
      if (!known.length && !npmScript) continue;
      targets.push({ policyFile: entry.policyFile, scenario: entry.scenario, ...(known.length && { checks: known }),
        ...(npmScript && { npmScript }) });
    }
    return targets.slice(0, 20);
  } catch {
    return [];
  }
}

// Read-only registered links for the context MCP. Same registry, realpath, unique-anchor and fingerprint rules
// as policyImplementation, but no Git diffs. status: 'unverified' (link files invalid), 'registered' (valid link,
// no receipt), 'passed'/'failed' (a receipt recorded for this exact fingerprint). Returns text of linked files.
export function registeredContext(root, project, source) {
  if (!root || typeof source !== 'string' || !source) return [];
  try {
    const digest = hash(policySource(source));
    const names = new Set(scenarioNames(policySource(source)));
    const report = json(resolve(root, receiptFile));
    const found = [];
    for (const entry of mappings(root, project)) {
      if (entry.policySha256 !== digest || !names.has(entry.scenario)) continue;
      const policy = projectFile(root, entry.policyFile, false);
      if (!policy || hash(policySource(policy.text)) !== digest) continue;
      const files = implementationFiles(root, entry);
      const version = fingerprint(entry, files);
      const receipt = version && files.checks.length ? report?.projects?.[project]?.[version] : undefined;
      const checks = entry.checks.flatMap(check => {
        const file = projectFile(root, check?.path);
        return file && typeof check.test === 'string' && check.test.length > 0 && check.test.length <= 250
          ? [{ path: check.path, test: check.test, sha256: file.sha256, text: file.text }] : [];
      });
      found.push({ scenario: entry.scenario, policyFile: entry.policyFile, checks,
        implementation: files.implementation.filter(Boolean),
        status: !version ? 'unverified' : receipt?.status === 'passed' ? 'passed' : receipt?.status === 'failed' ? 'failed' : 'registered' });
    }
    return found;
  } catch {
    return [];
  }
}

const evidenceKey = (version, screenId) => screenId ? hash(JSON.stringify([screenId, version])) : version;

const lineage = (kind, entry) => ({ identity: hash(JSON.stringify([kind, entry.policyFile, entry.scenario])),
  policyFile: entry.policyFile, scenario: entry.scenario, policySha256: entry.policySha256 });
const hasVerdict = record => record && (record.status === 'passed' || record.status === 'failed') && typeof record.checkedAt === 'string';
const attemptOf = (record, version) => typeof record?.lastAttempt?.at === 'string' && typeof record.lastAttempt.message === 'string'
  ? { at: record.lastAttempt.at, message: record.lastAttempt.message.slice(0, 300), version } : undefined;

function latestAttempt(store, kind, entry, version, visible) {
  if (!version) return;
  const current = visible(version) ? store[version] : undefined;
  let attempt = attemptOf(current, version);
  const identity = lineage(kind, entry).identity;
  for (const [previousVersion, record] of Object.entries(store)) {
    if (previousVersion === version || record?.identity !== identity || record.lastAttempt?.supersededBy !== version ||
        !visible(previousVersion)) continue;
    const previous = attemptOf(record, previousVersion);
    if (previous && previous.at > (current?.checkedAt ?? '') && previous.at > (attempt?.at ?? '')) attempt = previous;
  }
  return attempt;
}

// Only records whose stored lineage is internally consistent and matches the same policyFile/scenario are history.
function previousOf(store, kind, entry, version, visible) {
  const identity = lineage(kind, entry).identity;
  return Object.entries(store ?? {}).filter(([key, record]) => key !== version && hasVerdict(record) &&
    record.policyFile === entry.policyFile && record.scenario === entry.scenario && digestPattern.test(record.policySha256 ?? '') &&
    record.identity === identity && visible(key))
    .map(([key, record]) => ({ version: key, policyDigest: record.policySha256, status: record.status, checkedAt: record.checkedAt }))
    .sort((a, b) => b.checkedAt.localeCompare(a.checkedAt));
}

function reconnectionFiles(root, all, digest, priorDigests) {
  const files = new Set();
  for (const entry of all) {
    if (entry.policySha256 === digest) continue;
    const disk = projectFile(root, entry.policyFile, false);
    // Exact known source of this selection: the file now holds the selected policy, or an earlier version of it.
    if (priorDigests.has(entry.policySha256) || (disk && hash(policySource(disk.text)) === digest)) files.add(entry.policyFile);
  }
  return files;
}

export async function policyImplementationResponse(root, project, source, enabled = false, screenId, previousSources = []) {
  if (!source) return { evidence: [], scenarios: [] };
  source = policySource(source);
  const digest = hash(source);
  const names = scenarioNames(source);
  if (!root) return { evidence: [], scenarios: names };
  const needsCompletion = Boolean(screenId);
  const nodeStore = readEvidence(resolve(root, receiptFile)).projects[project] ?? {};
  const cucumberStore = readEvidence(resolve(root, cucumberFile)).projects[project] ?? {};
  const completions = needsCompletion ? readEvidence(resolve(root, completionFile)).projects[project] ?? {} : null;
  const visible = kind => key => kind === 'node' || !needsCompletion || Boolean(completions?.[key]?.completedAt);
  try {
    const changes = new Map();
    const all = mappings(root, project);
    const evidence = [];
    for (const entry of all) {
      if (entry.policySha256 !== digest || !names.includes(entry.scenario)) continue;
      const files = implementationFiles(root, entry);
      const version = fingerprint(entry, files);
      const receipt = version && files.checks.length ? nodeStore[version] : undefined;
      const cucumber = cucumberConfiguration(root, entry, version);
      const key = cucumber && evidenceKey(cucumber.version, screenId);
      const record = key ? cucumberStore[key] : undefined;
      const current = record?.runScope === runScope ? record : undefined;
      const completedAt = key && completions?.[key]?.completedAt;
      const blocked = needsCompletion && !completedAt;
      const shown = !blocked && hasVerdict(current) ? current : undefined;
      const status = !version ? 'unavailable' : receipt?.status === 'passed' ? 'passed' : receipt?.status === 'failed' ? 'failed' : 'unverified';
      const productTests = [];
      if (files.checks.length) {
        const lastAttempt = latestAttempt(nodeStore, 'node', entry, version, visible('node'));
        productTests.push({ kind: 'node', ...(version ? { version } : {}), status, ...(receipt?.checkedAt ? { checkedAt: receipt.checkedAt } : {}),
          ...(version ? {} : { unavailableReason: '구현 또는 테스트 파일의 경로를 다시 확인해 주세요.' }), runnable: false,
          ...(lastAttempt ? { lastAttempt } : {}),
          previous: previousOf(nodeStore, 'node', entry, version, visible('node')) });
      }
      if (entry.cucumber) {
        const lastAttempt = latestAttempt(cucumberStore, 'cucumber', entry, key, visible('cucumber'));
        const reason = !cucumber ? '정책, 구현 또는 테스트 파일을 다시 확인해 주세요.' : blocked ? '개발 완료가 기록된 뒤 실행할 수 있습니다.'
          : !enabled ? '이 프로젝트에서 로컬 Cucumber 실행이 꺼져 있습니다.' : undefined;
        productTests.push({ kind: 'cucumber', ...(cucumber ? { version: cucumber.version } : {}),
          status: !cucumber ? 'unavailable' : shown ? shown.status : 'unverified', ...(shown ? { checkedAt: shown.checkedAt } : {}),
          ...(reason ? { unavailableReason: reason } : {}), runnable: enabled && Boolean(cucumber) && !blocked,
          ...(lastAttempt ? { lastAttempt } : {}),
          previous: previousOf(cucumberStore, 'cucumber', entry, key, visible('cucumber')) });
      }
      const implementation = [];
      for (const ref of files.implementation.filter(Boolean)) {
        const changeKey = JSON.stringify([entry.baseCommit, ref.path, ref.sha256]);
        if (!changes.has(changeKey)) changes.set(changeKey, await sourceChange(root, entry.baseCommit, ref));
        implementation.push({ ...ref, change: changes.get(changeKey) });
      }
      evidence.push({ scenario: entry.scenario, policyFile: entry.policyFile, implementation,
        checks: files.checks.filter(Boolean).map(({ target, ...check }) => check),
        cucumber: entry.cucumber ? { runnable: enabled && Boolean(cucumber) && !blocked, blocked, completedAt,
          result: shown ? { status: shown.status, cases: shown.cases, outcomes: shown.outcomes, checkedAt: shown.checkedAt } : null,
          ...(!blocked && record && !current && { legacy: true }) } : null,
        status, checkedAt: receipt?.checkedAt, revision: receipt?.revision, productTests });
    }
    const covered = new Set(evidence.map(item => item.scenario));
    const missing = names.filter(name => !covered.has(name));
    const priorDigests = new Set(previousSources.filter(text => typeof text === 'string').map(text => hash(policySource(text))));
    const files = missing.length ? reconnectionFiles(root, all, digest, priorDigests) : new Set();
    const stored = [...Object.values(nodeStore), ...Object.values(cucumberStore)].filter(record =>
      record?.policySha256 !== digest && priorDigests.has(record?.policySha256) && typeof record.policyFile === 'string');
    let needsReconnection = false;
    for (const scenario of missing) {
      // Pair only by the exact policyFile and scenario title of an earlier connection to this same policy.
      const stale = [...new Map([...all.filter(entry => entry.scenario === scenario && files.has(entry.policyFile)),
        ...stored.filter(entry => entry.scenario === scenario)].map(entry => [entry.policyFile, entry])).values()];
      if (!stale.length) continue;
      needsReconnection = true;
      const productTests = ['node', 'cucumber'].flatMap(kind => {
        const previous = stale.flatMap(entry => previousOf(kind === 'node' ? nodeStore : cucumberStore, kind, entry, undefined, visible(kind)))
          .sort((a, b) => b.checkedAt.localeCompare(a.checkedAt));
        return previous.length ? [{ kind, status: 'unavailable', runnable: false, previous }] : [];
      });
      evidence.push({ scenario, policyFile: stale[0].policyFile, implementation: [], checks: [], cucumber: null,
        status: 'unavailable', historical: true, productTests });
    }
    return { evidence, scenarios: names, ...(needsReconnection ? { needsReconnection } : {}) };
  } catch {
    return { evidence: [], scenarios: names };
  }
}

export const policyImplementation = async (...args) => (await policyImplementationResponse(...args)).evidence;

// Merges per-version records (objects, or functions of the existing record) without dropping other records.
function writeEvidence(root, file, project, records) {
  const path = resolve(root, file);
  const report = readEvidence(path, true);
  const merged = { ...report.projects[project] };
  for (const [version, record] of Object.entries(records)) merged[version] = typeof record === 'function' ? record(merged[version]) : record;
  report.projects[project] = merged;
  mkdirSync(resolve(root, '.policy-canvas'), { recursive: true });
  const temporary = path + '.' + process.pid + '.tmp';
  writeFileSync(temporary, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
  renameSync(temporary, path);
}

export function completePolicyImplementation(root, project, policyFile, screenId) {
  if (!/^[a-z0-9-]{1,100}$/.test(screenId ?? '')) throw new Error('개발을 완료한 화면 ID를 지정해 주세요.');
  const entries = mappings(root, project).filter(item => item.policyFile === policyFile);
  if (!entries.length) throw new Error('해당 정책 파일의 구현 연결을 먼저 등록해 주세요.');
  const completedAt = new Date().toISOString();
  const records = {};
  for (const entry of entries) {
    const files = implementationFiles(root, entry);
    const config = cucumberConfiguration(root, entry, fingerprint(entry, files));
    const feature = config && projectFile(root, entry.policyFile, false);
    if (!feature || !scenarioNames(feature.text).includes(entry.scenario)) {
      throw new Error('이 버전의 제품 코드와 Cucumber 테스트를 먼저 연결해 주세요. ' + entry.scenario);
    }
    records[evidenceKey(config.version, screenId)] = { completedAt };
  }
  writeEvidence(root, completionFile, project, records);
  return entries.length;
}

function declarationPlan(source, scenario) {
  const matches = (policyDeclarations(source) ?? []).filter(item => item.title === scenario);
  const reject = reason => { throw new Error('선택한 시나리오를 실행할 수 없습니다. ' + reason); };
  if (matches.length !== 1) reject(matches.length ? '같은 제목의 시나리오가 둘 이상입니다.' : '정책에서 시나리오 선언을 찾지 못했습니다.');
  const [item] = matches;
  if (item.requiresExamples && !item.rows.length) reject('Examples 데이터 행이 없습니다.');
  return { scenario, line: item.line, rows: item.rows };
}

export async function runPolicyCucumber(root, project, source, scenario, screenId) {
  if (!root || !source || typeof scenario !== 'string') throw new Error('실행할 정책 시나리오를 다시 선택해 주세요.');
  const text = policySource(source);
  const entry = mappings(root, project).find(item => item.policySha256 === hash(text) && item.scenario === scenario);
  if (!entry || !scenarioNames(text).includes(scenario)) throw new Error('이 정책 버전에 연결된 Cucumber 테스트가 없습니다.');
  const input = () => cucumberConfiguration(root, entry, fingerprint(entry, implementationFiles(root, entry)));
  const config = input();
  if (!config) throw new Error('정책, 구현 또는 테스트 파일을 다시 확인해 주세요.');
  const key = evidenceKey(config.version, screenId);
  if (screenId && !readEvidence(resolve(root, completionFile)).projects[project]?.[key]?.completedAt) {
    throw new Error('개발 완료가 기록된 뒤 Cucumber 테스트를 실행할 수 있습니다.');
  }
  const selection = declarationPlan(text, scenario);
  if (runs.has(root)) throw new Error('이 저장소에서 실행 중인 테스트가 있습니다.');
  const env = Object.fromEntries(['PATH', 'HOME', 'USERPROFILE', 'SystemRoot', 'TMPDIR', 'TEMP', 'PLAYWRIGHT_BROWSERS_PATH']
    .flatMap(key => process.env[key] ? [[key, process.env[key]]] : []));
  runs.add(root);
  const meta = lineage('cucumber', entry);
  let supersededBy;
  const attempt = message => {
    try {
      writeEvidence(root, cucumberFile, project, { [key]: existing => ({
        ...existing, ...meta, lastAttempt: { at: new Date().toISOString(), message, supersededBy },
      }) });
    } catch { /* The original error is still reported. */ }
  };
  try {
    const failure = () => new Error('Cucumber를 실행하지 못했습니다. 등록된 테스트 파일과 실행 환경을 확인해 주세요.');
    const job = JSON.stringify({ ...selection, digest: entry.policySha256 });
    const execution = exec(process.execPath, [runFile, config.feature, ...config.support],
      { cwd: root, env, timeout: 100_000, maxBuffer: 512 * 1024 });
    execution.child.stdin.on('error', () => {}); // The child process exit reports execution failures.
    execution.child.stdin.end(job);
    const child = await execution.catch(error => {
      throw error?.killed || error?.signal ? new Error('Cucumber 실행이 제한 시간 안에 끝나지 않았습니다.') : failure();
    });
    let result;
    try {
      result = JSON.parse(child.stdout.trim().split('\n').at(-1));
    } catch { throw failure(); }
    if (typeof result?.mismatch === 'string') {
      throw new Error('선택한 시나리오만 실행되었는지 확인하지 못해 결과를 저장하지 않았습니다. 정책 파일을 확인한 뒤 다시 실행해 주세요.');
    }
    if (!['passed', 'failed'].includes(result?.status) || !Number.isInteger(result.cases) || result.cases < 1 ||
        !result.outcomes || typeof result.outcomes !== 'object') throw failure();
    const current = mappings(root, project).find(item => item.policySha256 === entry.policySha256 && item.scenario === scenario);
    const currentVersion = current && cucumberConfiguration(root, current, fingerprint(current, implementationFiles(root, current)))?.version;
    if (JSON.stringify(current) !== JSON.stringify(entry) || config.version !== currentVersion) {
      if (current?.policyFile === entry.policyFile) supersededBy = evidenceKey(currentVersion, screenId);
      throw new Error('검증 중 구현 또는 테스트가 바뀌었습니다. 테스트를 다시 실행해 주세요.');
    }
    const record = { status: result.status, cases: result.cases, outcomes: result.outcomes, runScope, checkedAt: new Date().toISOString() };
    writeEvidence(root, cucumberFile, project, { [key]: { ...record, ...meta } });
    return record;
  } catch (error) {
    attempt(error instanceof Error ? error.message : 'Cucumber 실행 중 오류가 발생했습니다.');
    throw error;
  } finally {
    runs.delete(root);
  }
}

const escapePattern = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function verifyPolicyImplementation(root, project) {
  const entries = mappings(root, project);
  if (!entries.length) throw new Error('프로젝트에 등록한 구현 연결을 찾지 못했습니다.');
  const revision = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout?.trim() || null;
  const records = {};
  let passed = true;
  let changed = false;
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  for (const entry of entries) {
    const policy = projectFile(root, entry.policyFile, false);
    if (!policy || hash(policy.text) !== entry.policySha256 || !scenarioNames(policy.text).includes(entry.scenario)) {
      throw new Error('연결할 정책 파일 또는 시나리오가 변경됐습니다. ' + entry.policyFile);
    }
    const files = implementationFiles(root, entry);
    const version = fingerprint(entry, files);
    if (!version) throw new Error('구현 또는 검증 파일의 경로를 다시 확인해 주세요. ' + entry.scenario);
    if (!files.checks.length) continue;
    let failed = false;
    let error;
    for (const check of files.checks) {
      const test = spawnSync(process.execPath, ['--test', '--test-reporter=tap',
        '--test-name-pattern=^' + escapePattern(check.test) + '$', check.target],
      { cwd: root, env, encoding: 'utf8', timeout: 120_000, maxBuffer: 1024 * 1024 });
      process.stdout.write(test.stdout ?? '');
      process.stderr.write(test.stderr ?? '');
      const out = test.stdout ?? '';
      const name = escapePattern(check.test);
      if (!test.error && !test.signal && test.status === 0 && new RegExp('^ok \\d+ - ' + name + '$', 'm').test(out)) continue;
      if (!test.error && !test.signal && new RegExp('^not ok \\d+ - ' + name + '$', 'm').test(out)) failed = true;
      else error ??= test.error?.code === 'ETIMEDOUT' ? '테스트가 제한 시간 안에 끝나지 않았습니다.'
        : test.error ? '테스트 프로세스를 시작하지 못했습니다.' : test.signal ? '테스트 프로세스가 중단되었습니다.'
        : test.status === 0 ? '선택한 테스트를 찾지 못했습니다.' : '테스트 러너가 오류로 종료되었습니다.';
    }
    const meta = lineage('node', entry);
    const current = mappings(root, project).find(item => item.policySha256 === entry.policySha256 && item.scenario === entry.scenario &&
      item.policyFile === entry.policyFile);
    const currentVersion = current && fingerprint(current, implementationFiles(root, current));
    if (JSON.stringify(current) !== JSON.stringify(entry) || hash(projectFile(root, entry.policyFile, false)?.text ?? '') !== entry.policySha256 ||
        version !== currentVersion) {
      changed = true;
      passed = false;
      const message = '검증 중에 구현 또는 테스트 파일이 변경됐습니다.';
      records[version] = existing => ({ ...existing, ...meta, lastAttempt: { at: new Date().toISOString(), message,
        supersededBy: currentVersion === version ? undefined : currentVersion } });
      continue;
    }
    if (error) {
      passed = false;
      const message = error;
      records[version] = existing => ({ ...existing, ...meta, lastAttempt: { at: new Date().toISOString(), message } });
      continue;
    }
    records[version] = { checkedAt: new Date().toISOString(), revision, status: failed ? 'failed' : 'passed', ...meta };
    passed &&= !failed;
  }
  writeEvidence(root, receiptFile, project, records);
  if (changed) throw new Error('검증 중에 구현 또는 테스트 파일이 변경됐습니다. 다시 검증해 주세요.');
  return passed;
}
