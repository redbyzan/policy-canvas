import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { Writable } from 'node:stream';
import { loadSources, runCucumber } from '@cucumber/cucumber/api';

// Read the job on stdin so a large list of Examples row lines does not exceed argv limits.
// The parent treats `{ mismatch }` as "the run did not match the approved selection"; any other shape is a normal result.
const [feature, ...support] = process.argv.slice(2);
let job = '';
for await (const chunk of process.stdin.setEncoding('utf8')) job += chunk;
const { scenario, line, rows, digest } = JSON.parse(job);
const expected = (rows.length ? rows : [line]).sort((a, b) => a - b);
const real = path => { try { return realpathSync(resolve(path)); } catch { return path; } };
const featurePath = real(feature);
const sameLines = actual => actual.length === expected.length && [...actual].sort((a, b) => a - b).every((item, index) => item === expected[index]);
const escapePattern = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const sourceDigest = source => createHash('sha256').update(source, 'utf8').digest('hex');
const quiet = new Writable({ write(_chunk, _encoding, done) { done(); } });
const environment = { stdout: quiet, stderr: quiet };

async function main() {
  if (sourceDigest(readFileSync(featurePath, 'utf8')) !== digest) return { mismatch: 'source' };
  const sources = { paths: [feature + ':' + line], defaultDialect: 'en', names: rows.length ? [] : ['^' + escapePattern(scenario) + '$'],
    tagExpression: '', order: 'defined' };
  const { plan, errors } = await loadSources(sources, environment);
  if (errors.length || !plan.length || !sameLines(plan.map(item => item.location.line)) ||
      plan.some(item => real(item.uri) !== featurePath)) return { mismatch: 'plan' };

  const outcomes = {};
  const cases = new Map();
  const pickles = new Map();
  const started = new Map();
  const finished = new Set();
  const sourceDigests = [];
  const lines = new Map();
  let scenarioId;
  let unexpectedFinish = false;
  let failedHook = false;
  const { success } = await runCucumber({
    sources,
    support: { importPaths: support, requirePaths: [], requireModules: [] },
    formats: { files: {}, options: {}, publish: false, stdout: 'summary' },
    runtime: { dryRun: false, strict: true, failFast: false, retry: 0, retryTagFilter: '',
      parallel: 0, filterStacktraces: true, worldParameters: {} },
  }, environment, envelope => {
    if (envelope.source && real(envelope.source.uri) === featurePath) {
      sourceDigests.push(sourceDigest(envelope.source.data));
    }
    if (envelope.gherkinDocument && real(envelope.gherkinDocument.uri) === featurePath) {
      const children = envelope.gherkinDocument.feature?.children ?? [];
      const declaration = children.flatMap(child => child.rule ? child.rule.children : [child])
        .find(child => child.scenario?.location.line === line && child.scenario.name === scenario)?.scenario;
      if (declaration) {
        scenarioId = declaration.id;
        lines.set(declaration.id, line);
        for (const example of declaration.examples) for (const row of example.tableBody) lines.set(row.id, row.location.line);
      }
    }
    if (envelope.pickle) pickles.set(envelope.pickle.id, envelope.pickle);
    if (envelope.testCase) cases.set(envelope.testCase.id, envelope.testCase);
    if (envelope.testCaseStarted) {
      const testCase = cases.get(envelope.testCaseStarted.testCaseId);
      started.set(envelope.testCaseStarted.id, { steps: testCase?.testSteps, pickle: pickles.get(testCase?.pickleId) });
    }
    if (envelope.testCaseFinished) {
      const { testCaseStartedId, willBeRetried } = envelope.testCaseFinished;
      if (willBeRetried || !started.has(testCaseStartedId) || finished.has(testCaseStartedId)) unexpectedFinish = true;
      finished.add(testCaseStartedId);
    }
    const step = envelope.testStepFinished;
    if (!step) return;
    const status = step.testStepResult.status;
    if (started.get(step.testCaseStartedId)?.steps?.some(item => item.id === step.testStepId && item.pickleStepId)) {
      outcomes[status] = (outcomes[status] ?? 0) + 1;
    } else if (status !== 'PASSED') failedHook = true;
  });

  // Attest what actually ran: the approved source, and only the selected declaration's cases.
  const ran = Array.from(started.values(), item => item.pickle);
  if (sourceDigests.length !== 1 || sourceDigests[0] !== digest || !scenarioId ||
      ran.some(pickle => !pickle || real(pickle.uri) !== featurePath || pickle.astNodeIds[0] !== scenarioId || !lines.has(pickle.astNodeIds.at(-1))) ||
      !sameLines(ran.map(pickle => lines.get(pickle.astNodeIds.at(-1)))) ||
      unexpectedFinish || finished.size !== started.size) return { mismatch: 'run' };
  const passed = success && !failedHook && outcomes.PASSED > 0 && Object.keys(outcomes).every(status => status === 'PASSED');
  return { status: passed ? 'passed' : 'failed', cases: finished.size, outcomes };
}

console.log(JSON.stringify(await main()));
