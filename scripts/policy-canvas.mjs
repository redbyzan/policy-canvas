#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OnboardError, buildOnboarding, isOwnedBuild, writeOnboarding } from '../lib/onboard.mjs';
import { installSkills } from '../lib/skills-install.mjs';
import { approveCommand, localOrigin, readCliProof, resolveTarget, reviewCommand, statusCommand, terminalText } from '../lib/policy-review-client.mjs';
import { developmentClient, developmentRequestId } from '../lib/development-request-client.mjs';
import { completePolicyImplementation, verifyPolicyImplementation } from '../lib/policy-implementation.mjs';
import { AstBuilder, GherkinClassicTokenMatcher, Parser } from '@cucumber/gherkin';
import { IdGenerator } from '@cucumber/messages';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const configDirectory = '.policy-canvas';
const configPath = resolve(configDirectory, 'config.json');
const codexDevelopmentKeyFile = configDirectory + '/state/codex-handoff.key';
const cliApprovalProofFile = configDirectory + '/state/cli-approval.key';
const DEFAULT_DEV_PORT = 18479;
const FEATURE_ENV = 'POLICY_CANVAS_FEATURE';
const SCENARIO_ENV = 'POLICY_CANVAS_SCENARIO';

function fail(message) {
  process.stderr.write('policy-canvas: ' + message + '\n');
  process.exit(1);
}

function parseArgs(argv) {
  const command = argv[0];
  const options = Object.create(null);
  for (let index = 1; index < argv.length; index++) {
    const argument = argv[index];
    if (!argument.startsWith('--')) fail('알 수 없는 인자입니다: ' + argument);
    const inline = argument.includes('=');
    const key = inline ? argument.slice(2, argument.indexOf('=')) : argument.slice(2);
    if (inline) { options[key] = argument.slice(argument.indexOf('=') + 1); continue; }
    const value = argv[++index];
    if (value === undefined || value.startsWith('--')) fail('--' + key + ' 값이 필요합니다.');
    options[key] = value;
  }
  return { command, options };
}

function readConfig() {
  safeRepoRelative(configDirectory + '/config.json', '설정');
  if (!existsSync(configPath)) {
    fail('설정이 없습니다. 먼저 `policy-canvas init`을 실행해 주세요.');
  }
  let config;
  try { config = JSON.parse(readFileSync(configPath, 'utf8')); }
  catch { fail(configPath + ' 파일을 해석하지 못했습니다.'); }
  if (config?.version !== 1 || ![config.scenarioBindings, config.removalBindings].every(isRecord)) {
    fail('설정의 버전과 정책 바인딩을 확인해 주세요.');
  }
  return config;
}

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function safeRepoRelative(value, label) {
  if (typeof value !== 'string' || !value.trim() || isAbsolute(value)) fail(label + ' 경로는 저장소 상대 경로여야 합니다.');
  const target = resolve(value);
  const local = relative(process.cwd(), target);
  if (local === '..' || local.startsWith('..' + sep) || isAbsolute(local)) fail(label + ' 경로가 저장소를 벗어납니다.');
  const actual = existsSync(target) ? relative(realpathSync(process.cwd()), realpathSync(target)) : local;
  if (actual === '..' || actual.startsWith('..' + sep) || isAbsolute(actual)) fail(label + ' 경로가 저장소를 벗어납니다.');
  return value;
}

function readProjectPath(value) {
  const build = safeRepoRelative(value, 'projectBuild');
  if (!statSync(resolve(build, 'project.json'), { throwIfNoEntry: false })?.isFile()) {
    fail('화면 빌드 폴더에 project.json이 필요합니다.');
  }
  return build;
}

function parsePort(value, fallback = DEFAULT_DEV_PORT) {
  if (value === undefined) return fallback;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) fail('포트는 1024~65535 범위로 지정해 주세요.');
  return port;
}

function commandInit(options) {
  if (existsSync(configPath)) fail('이미 초기화되어 있습니다. 기존 .policy-canvas/config.json을 확인해 주세요.');
  if (!options['project-build']) fail('--project-build <디렉터리>가 필요합니다.');
  const build = readProjectPath(options['project-build']);
  const policyRoot = safeRepoRelative(options['policy-root'] ?? 'policies', '--policy-root');
  const config = {
    version: 1,
    port: parsePort(options.port),
    projectBuild: build,
    policyRoot,
    scenarioBindings: {},
    removalBindings: {},
  };
  safeRepoRelative(configDirectory, '설정');
  mkdirSync(configDirectory, { recursive: true });
  const ignore = resolve(safeRepoRelative(configDirectory + '/.gitignore', '제외 목록'));
  const previous = existsSync(ignore) ? readFileSync(ignore, 'utf8') : '';
  const exclusions = ['state/', 'operations.local.json', 'onboarded/'].filter(path => !previous.split(/\r?\n/).includes(path));
  if (exclusions.length) writeFileSync(ignore, previous + (previous && !previous.endsWith('\n') ? '\n' : '') + exclusions.join('\n') + '\n');
  writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n', { flag: 'wx' });
  process.stdout.write('준비 완료: ' + configPath + '\n');
  process.stdout.write('다음: 정책 시나리오를 scenarioBindings에 연결하고 `policy-canvas check --base <git-ref>` 를 실행하세요.\n');
}

function commandSkills(args) {
  if (args[0] !== 'install' || args.length > 1) fail('사용법: policy-canvas skills install');
  for (const { target, action } of installSkills(realpathSync(process.cwd()))) {
    process.stdout.write((action === 'same' ? '이미 최신: ' : '설치: ') + target + '/SKILL.md\n');
  }
}

function commandOnboard(options) {
  if (!options.manifest) fail('--manifest <저장소 상대 경로>가 필요합니다.');
  const root = realpathSync(process.cwd());
  const built = buildOnboarding(root, safeRepoRelative(options.manifest, '--manifest'));
  const { directory, created } = writeOnboarding(root, built);
  const { report } = built;
  process.stdout.write((created ? '생성: ' : '변경 없음: ') + directory + '\n');
  process.stdout.write('화면 ' + report.frames + '개 (캡처 ' + report.captured + ', 공백 ' + report.gaps.length + '), 등록 정책 ' + report.policies + '개, 검토 초안 ' + report.proposals + '개\n');
  if (report.html) process.stdout.write('편집 가능한 HTML 화면 ' + report.html + '개\n');
  for (const gap of report.gaps) process.stdout.write('공백: ' + gap.id + ' — ' + gap.reason + '\n');
  for (const item of report.unobserved) process.stdout.write('미관찰: ' + item.item + ' — ' + item.reason + '\n');
  if (report.standardsWithEvidence.length) process.stdout.write('근거 파일이 연결된 표준: ' + report.standardsWithEvidence.join(', ') + '\n');
  if (report.standardsUnobserved.length) process.stdout.write('증거 없음(미관찰): ' + report.standardsUnobserved.join(', ') + '\n');
  if (report.unlinkedPolicies.length) process.stdout.write('화면에 연결되지 않은 정책: ' + report.unlinkedPolicies.join(', ') + '\n');
  if (!existsSync(configPath)) {
    commandInit({ 'project-build': directory });
    return;
  }
  const before = readFileSync(safeRepoRelative(configDirectory + '/config.json', '설정'), 'utf8');
  const config = readConfig();
  if (config.projectBuild === directory) return;
  if (isOwnedBuild(root, config.projectBuild, built.id)) {
    const temporary = mkdtempSync(resolve(configDirectory, '.config-'));
    const path = resolve(temporary, 'config.json');
    try {
      writeFileSync(path, JSON.stringify({ ...config, projectBuild: directory }, null, 2) + '\n', { mode: 0o600 });
      if (readFileSync(configPath, 'utf8') !== before) throw new OnboardError('설정이 변경됐습니다. 새 설정을 확인하고 다시 실행해 주세요.');
      renameSync(path, configPath);
    } finally {
      rmSync(temporary, { recursive: true, force: true });
    }
    process.stdout.write('이전 온보딩 빌드에서 새 빌드로 projectBuild를 바꿨습니다. 다른 설정과 이전 폴더는 그대로입니다.\n');
  } else {
    process.stdout.write('기존 설정을 유지했습니다. 이 빌드를 보려면: policy-canvas dev --project-build ' + directory + '\n');
  }
}

function commandDev(options = {}) {
  const config = readConfig();
  const port = parsePort(options.port ?? config.port);
  const stateDirectory = resolve(safeRepoRelative(configDirectory + '/state', '상태'));
  const projectBuild = readProjectPath(options['project-build'] ?? config.projectBuild);
  const projects = resolve(stateDirectory, 'projects.json');
  const sources = resolve(stateDirectory, 'project-sources.json');
  const registry = configDirectory + '/operations.local.json';
  const operationRegistry = existsSync(registry) ? resolve(safeRepoRelative(registry, '도구·API 등록부')) : undefined;
  mkdirSync(stateDirectory, { recursive: true, mode: 0o700 });
  // The server treats an explicit registry path as required; seed empty ones on first run.
  if (!existsSync(projects)) writeFileSync(projects, '[]\n');
  if (!existsSync(sources)) writeFileSync(sources, '{}\n');
  // Project-local isolation: drop inherited POLICY_CANVAS_* settings, then set our own.
  const env = { ...process.env };
  const reviewBridgeBundle = env.POLICY_CANVAS_REVIEW_BRIDGE_BUNDLE;
  for (const key of Object.keys(env)) if (key.startsWith('POLICY_CANVAS_')) delete env[key];
  Object.assign(env, {
    POLICY_CANVAS_LOCAL_HANDOFF: '1',
    POLICY_CANVAS_PORT: String(port),
    POLICY_CANVAS_STATE: stateDirectory,
    POLICY_CANVAS_PROJECTS: projects,
    POLICY_CANVAS_PROJECT: resolve(projectBuild),
    POLICY_CANVAS_IMPLEMENTATION_ROOT: process.cwd(),
    ...(options.cucumber === 'local' && { POLICY_CANVAS_CUCUMBER: '1' }),
    POLICY_CANVAS_SOURCES: sources,
    ...(reviewBridgeBundle && { POLICY_CANVAS_REVIEW_BRIDGE_BUNDLE: resolve(reviewBridgeBundle) }),
    ...(operationRegistry && { POLICY_CANVAS_OPERATION_REGISTRY: operationRegistry }),
  });
  if (process.getuid) {
    try { env.POLICY_CANVAS_CLI_PROOF = provisionCliApprovalProof(); }
    catch { process.stderr.write('policy-canvas: 로컬 CLI 승인 권한 파일을 준비하지 못했습니다. 캔버스에서 승인하거나 파일의 소유권과 권한을 확인해 주세요.\n'); }
  }
  const keyFile = safeRepoRelative(codexDevelopmentKeyFile, '개발 승인 키');
  try { writeFileSync(keyFile, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  const key = readFileSync(keyFile, 'utf8');
  if (!/^[a-f0-9]{64}$/.test(key)) fail('로컬 개발 승인 키를 확인해 주세요.');
  env.POLICY_CANVAS_CODEX_DEVELOPMENT_KEY = key;
  const thread = options['codex-thread'] ?? config.codexThread;
  if (thread !== undefined && thread !== 'off') {
    const target = thread === 'current' ? process.env.CODEX_THREAD_ID : thread;
    const remote = options['codex-remote'];
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(target ?? '')) {
      fail('--codex-thread에 Codex 세션 ID를 지정해 주세요. Codex 앱 세션에서 current를 사용할 수 있습니다.');
    }
    if (remote && !/^ws:\/\/127\.0\.0\.1:\d{1,5}$/.test(remote)) fail('--codex-remote에는 로컬 App Server의 WebSocket 주소를 지정해 주세요.');
    env.POLICY_CANVAS_CODEX_THREAD = target;
    if (remote) env.POLICY_CANVAS_CODEX_REMOTE = remote;
  }
  const child = spawn(process.execPath, [resolve(packageRoot, 'server.mjs')], { stdio: 'inherit', env });
  const stop = () => child.kill('SIGTERM');
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  child.on('exit', (code, signal) => process.exit(signal ? 0 : (code ?? 1)));
}

// Local single-operator authority for terminal approvals: a random secret only this OS account can read.
function provisionCliApprovalProof() {
  const file = resolve(safeRepoRelative(cliApprovalProofFile, 'CLI 승인 권한'));
  try { writeFileSync(file, randomBytes(32).toString('hex') + '\n', { mode: 0o600, flag: 'wx' }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  readCliProof(file);
  return file;
}

const approvalOptions = {
  review: ['project', 'screen', 'url'],
  'review-status': ['project', 'screen', 'url', 'digest'],
  approve: ['project', 'screen', 'url', 'digest', 'revision'],
};

async function commandReview(command, options) {
  for (const key of Object.keys(options)) if (!approvalOptions[command].includes(key)) fail('--' + key + '는 ' + command + ' 명령에서 사용할 수 없습니다.');
  try {
    const origin = localOrigin(options.url ?? 'http://127.0.0.1:' + parsePort(existsSync(configPath) ? readConfig().port : undefined, 18473));
    const { projectId, screenId } = await resolveTarget(origin, options);
    const write = text => process.stdout.write(text);
    if (command === 'review') return await reviewCommand({ origin, projectId, screenId, write });
    if (!/^[a-f0-9]{64}$/.test(options.digest ?? '')) fail('--digest에 검토한 64자리 지문을 지정해 주세요.');
    if (command === 'review-status') return await statusCommand({ origin, projectId, screenId, digest: options.digest, write });
    const revision = Number(options.revision);
    if (!/^(0|[1-9]\d*)$/.test(options.revision ?? '') || !Number.isSafeInteger(revision)) {
      fail('--revision에 `review`가 표시한 리비전을 지정해 주세요.');
    }
    if (!process.getuid) fail('터미널 승인은 로컬 계정의 파일 소유권을 확인할 수 있는 환경에서 사용할 수 있습니다. 캔버스에서 승인해 주세요.');
    const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY);
    const proof = readCliProof(resolve(safeRepoRelative(cliApprovalProofFile, 'CLI 승인 권한')));
    return await approveCommand({ origin, projectId, screenId, digest: options.digest, revision,
      proof, input: process.stdin, output: process.stdout, interactive });
  } catch (error) { fail(error.message); }
}

function git(args) {
  const result = spawnSync('git', args, { encoding: 'utf8' });
  if (result.status !== 0) fail('git 명령이 실패했습니다: git ' + args.join(' '));
  return result.stdout;
}

function scenariosOf(path) {
  safeRepoRelative(path, '정책');
  let document;
  try {
    document = new Parser(new AstBuilder(IdGenerator.incrementing()), new GherkinClassicTokenMatcher())
      .parse(readFileSync(path, 'utf8'));
  } catch (error) {
    fail(path + ' 파일의 Gherkin을 해석하지 못했습니다. (' + (error instanceof Error ? error.message : error) + ')');
  }
  const scenarios = [];
  for (const child of document.feature?.children ?? []) {
    if (child.scenario) scenarios.push(child.scenario.name.trim());
    for (const nested of child.rule?.children ?? []) if (nested.scenario) scenarios.push(nested.scenario.name.trim());
  }
  return scenarios;
}

function consumerScripts() {
  try { return JSON.parse(readFileSync('package.json', 'utf8')).scripts ?? {}; }
  catch { fail('이 디렉터리에서 package.json을 찾지 못했습니다.'); }
}

function runBinding(script, feature, scenario) {
  const env = { ...process.env, [FEATURE_ENV]: feature, [SCENARIO_ENV]: scenario ?? '' };
  const args = ['run', script, '--', feature, ...(scenario === undefined ? [] : [scenario])];
  const npmCli = process.env.npm_execpath;
  const result = npmCli
    ? spawnSync(process.execPath, [npmCli, ...args], { stdio: 'inherit', env })
    : spawnSync('npm', args, { stdio: 'inherit', env });
  return result.status === 0;
}

function commandCheck(options) {
  const base = options.base;
  if (!base) fail('--base <git-ref> 가 필요합니다.');
  const config = readConfig();
  const policyRoot = safeRepoRelative(config.policyRoot ?? 'policies', 'policyRoot');
  const { scenarioBindings, removalBindings } = config;
  const scripts = consumerScripts();

  const baseCommit = git(['rev-parse', '--verify', '--end-of-options', base + '^{commit}']).trim();
  const forkPoint = git(['merge-base', 'HEAD', baseCommit]).trim();
  const paths = git(['diff', '--relative', '--name-status', '-z', '--no-renames', forkPoint, '--', policyRoot]).split('\0');
  const changed = new Map();
  for (let index = 0; index + 1 < paths.length; index += 2) {
    const [status, path] = [paths[index], paths[index + 1]];
    if (path.endsWith('.feature')) changed.set(path, status === 'D' ? 'deleted' : 'present');
  }
  for (const line of git(['ls-files', '--others', '--exclude-standard', '-z', '--', policyRoot]).split('\0')) {
    if (line.endsWith('.feature')) changed.set(line, 'present');
  }
  if (!changed.size) {
    process.stdout.write('변경된 정책 파일이 없습니다.\n');
    return;
  }

  const failures = [];
  const queue = [];
  const verifyScript = (script, label) => {
    if (typeof script !== 'string' || !script.trim() || script.startsWith('-') || !Object.hasOwn(scripts, script)) {
      failures.push(label + ': 실행 가능한 npm 스크립트 바인딩이 없습니다. (' + JSON.stringify(script) + ')');
      return false;
    }
    return true;
  };

  const currentBindings = new Set();
  for (const [feature, state] of [...changed].sort(([a], [b]) => a.localeCompare(b))) {
    if (state === 'deleted' || !existsSync(feature)) {
      const script = removalBindings[feature];
      if (script === undefined) {
        failures.push(feature + ': 삭제된 정책입니다. removalBindings에 제거 확인 스크립트를 명시해 주세요.');
        continue;
      }
      if (verifyScript(script, feature + ' (삭제 확인)')) queue.push({ script, feature });
      continue;
    }
    const scenarios = scenariosOf(feature);
    const duplicates = scenarios.filter((name, index) => scenarios.indexOf(name) !== index);
    if (duplicates.length) failures.push(feature + ': 시나리오 이름이 중복됩니다. (' + [...new Set(duplicates)].join(', ') + ')');
    if (!scenarios.length) failures.push(feature + ': 확인할 시나리오가 없습니다.');
    for (const scenario of new Set(scenarios)) {
      const key = feature + '::' + scenario;
      currentBindings.add(key);
      const script = scenarioBindings[key];
      const label = key;
      if (script === undefined) { failures.push(label + ': 시나리오 바인딩이 없습니다.'); continue; }
      if (verifyScript(script, label)) queue.push({ script, feature, scenario });
    }
  }

  // Stale bindings: configured keys that reference this change set but no longer resolve.
  for (const key of Object.keys(scenarioBindings)) {
    const separator = key.indexOf('.feature::');
    const feature = separator < 0 ? '' : key.slice(0, separator + '.feature'.length);
    if (changed.has(feature) && !currentBindings.has(key)) {
      failures.push(key + ': 더 이상 존재하지 않는 시나리오를 가리키는 오래된 바인딩입니다.');
    }
  }
  for (const feature of Object.keys(removalBindings)) {
    if (changed.has(feature) && changed.get(feature) !== 'deleted') {
      failures.push(feature + ': 존재하는 정책에 대한 삭제 확인 바인딩은 제거해 주세요.');
    }
  }

  if (failures.length) {
    for (const failure of failures) process.stderr.write('policy-canvas: ' + failure + '\n');
    process.exit(1);
  }

  let failed = false;
  for (const item of queue) {
    process.stdout.write('실행: ' + item.script + ' (' + item.feature + (item.scenario ? ' :: ' + item.scenario : '') + ')\n');
    if (!runBinding(item.script, item.feature, item.scenario)) {
      process.stderr.write('policy-canvas: ' + item.script + ' 실행이 실패했습니다.\n');
      failed = true;
    }
  }
  if (failed) process.exit(1);
  process.stdout.write('정책 확인을 통과했습니다. (' + queue.length + ' 바인딩)\n');
}

const args = process.argv.slice(2);
if (args[0] === 'skills') {
  try { commandSkills(args.slice(1)); } catch (error) { if (error instanceof OnboardError) fail(error.message); throw error; }
  process.exit(0);
}
if (args[0] === 'storage') {
  const { command, options } = parseArgs(args.slice(1));
  if ((command !== 'migrate' && command !== 'export') ||
      Object.keys(options).some(key => command !== 'export' || key !== 'output') ||
      (command === 'export' && !options.output?.trim())) {
    fail('사용법: policy-canvas storage migrate | storage export --output <새 폴더>');
  }
  const stateDirectory = resolve(safeRepoRelative(configDirectory + '/state', '상태'));
  try {
    const { migrateSnapshots, exportSnapshots } = await import('../apps/api/dist/state/sqlite.js');
    if (command === 'migrate') {
      const changed = migrateSnapshots(stateDirectory);
      process.stdout.write(changed ? 'SQLite 상태로 전환했습니다.\n' : '이미 SQLite 상태를 사용합니다.\n');
    } else {
      exportSnapshots(stateDirectory, resolve(options.output));
      process.stdout.write('현재 상태를 JSON 형식으로 내보냈습니다.\n');
    }
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
  process.exit(0);
}
const { command, options } = parseArgs(args);
if (command === 'onboard') {
  try { commandOnboard(options); } catch (error) { if (error instanceof OnboardError) fail(error.message); throw error; }
}
else if (command === 'init') commandInit(options);
else if (command === 'dev') commandDev(options);
else if (command === 'check') commandCheck(options);
else if (command === 'verify-implementation') {
  if (!/^[a-z0-9-]{1,64}$/.test(options.project ?? '')) fail('--project에 프로젝트 ID를 지정해 주세요.');
  try {
    if (!verifyPolicyImplementation(process.cwd(), options.project)) fail('연결된 구현 검사가 실패했습니다.');
  } catch (error) { fail(error.message); }
}
else if (['development-requests', 'attach-evidence', 'complete-request'].includes(command)) {
  const { project, request, url, file } = options;
  if (!/^[a-z0-9-]{1,64}$/.test(project ?? '') ||
      ((request !== undefined || command !== 'development-requests') && !developmentRequestId.safeParse(request).success)) {
    fail('--project <프로젝트 ID>와 필요한 경우 --request <개발 요청 ID>를 지정해 주세요.');
  }
  if (command === 'attach-evidence' && !file?.trim()) fail('--file <프로젝트 안의 HTML 또는 이미지 경로>를 지정해 주세요.');
  try {
    const client = developmentClient(url ?? 'http://127.0.0.1:' + parsePort(readConfig().port));
    if (command === 'complete-request') {
      const { completion } = await client.complete(project, request, resolve(cliApprovalProofFile));
      process.stdout.write('개발 완료를 기록했습니다. ' + completion.commit + '\n');
    } else {
      let data;
      if (command === 'attach-evidence') data = await client.attach(project, request, file);
      else if (!request) data = await client.list(project);
      else {
        const detail = await client.read(project, request);
        const { inboxUrl, files } = client.links(project, request, detail.request.evidence);
        data = { ...detail, inboxUrl, request: { ...detail.request, evidence: files } };
      }
      process.stdout.write(terminalText(JSON.stringify(data, null, 2)).text + '\n');
    }
  } catch (error) { fail(error.message); }
}
else if (command === 'complete-implementation') {
  if (!/^[a-z0-9-]{1,64}$/.test(options.project ?? '') || !options.screen || !options.policy) {
    fail('--project <프로젝트 ID>, --screen <화면 ID>, --policy <정책 파일 경로>를 지정해 주세요.');
  }
  try {
    const count = completePolicyImplementation(process.cwd(), options.project, options.policy, options.screen);
    process.stdout.write('개발 완료를 기록했습니다. ' + count + '개 시나리오를 캔버스에서 테스트할 수 있습니다.\n');
  } catch (error) { fail(error.message); }
}
else if (command === 'review' || command === 'review-status' || command === 'approve') {
  process.exitCode = await commandReview(command, options);
}
else if (command === 'mcp') {
  const explicitUrl = options.url ?? process.env.POLICY_CANVAS_MCP_URL;
  const port = explicitUrl ? undefined : parsePort(existsSync(configPath) ? readConfig().port : undefined, 18473);
  const origin = explicitUrl ?? 'http://127.0.0.1:' + port;
  try {
    const { runAgentReviewMcp } = await import('../lib/agent-review-mcp.mjs');
    const { version } = JSON.parse(readFileSync(resolve(packageRoot, 'package.json'), 'utf8'));
    await runAgentReviewMcp({ origin, version, developmentKeyFile: resolve(codexDevelopmentKeyFile),
      cliProofFile: resolve(cliApprovalProofFile) });
  } catch (error) {
    fail(error.message);
  }
}
else fail('사용법: policy-canvas <init|dev|check|review|approve|review-status|verify-implementation|complete-implementation|development-requests|attach-evidence|complete-request|onboard|skills install|mcp|storage> [옵션]');
