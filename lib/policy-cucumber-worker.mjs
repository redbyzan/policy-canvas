import { Writable } from 'node:stream';
import { loadSources, runCucumber } from '@cucumber/cucumber/api';

const [feature, scenario, ...support] = process.argv.slice(2);
const escapePattern = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const escaped = escapePattern(scenario);
const sources = { paths: [feature], defaultDialect: 'en', name: ['^' + escaped + '$'], tagExpression: '', order: 'defined' };
const quiet = new Writable({ write(_chunk, _encoding, done) { done(); } });
const environment = { stdout: quiet, stderr: quiet };
const { plan, errors } = await loadSources(sources, environment);
if (errors.length || !plan.length) throw new Error('실행할 정책 시나리오가 없습니다.');

const outcomes = {};
const cases = new Map();
const started = new Map();
let completed = 0;
let failedHook = false;
const { success } = await runCucumber({
  sources,
  support: { importPaths: support, requirePaths: [], requireModules: [] },
  formats: { files: {}, options: {}, publish: false, stdout: 'summary' },
  runtime: { dryRun: false, strict: true, failFast: false, retry: 0, retryTagFilter: '',
    parallel: 0, filterStacktraces: true, worldParameters: {} },
}, environment, envelope => {
  if (envelope.testCase) cases.set(envelope.testCase.id, envelope.testCase.testSteps);
  if (envelope.testCaseStarted) {
    started.set(envelope.testCaseStarted.id, cases.get(envelope.testCaseStarted.testCaseId));
  }
  if (envelope.testCaseFinished) completed++;
  const step = envelope.testStepFinished;
  if (!step) return;
  const status = step.testStepResult.status;
  if (started.get(step.testCaseStartedId)?.some(item => item.id === step.testStepId && item.pickleStepId)) {
    outcomes[status] = (outcomes[status] ?? 0) + 1;
  } else if (status !== 'PASSED') failedHook = true;
});
const passed = success && !failedHook && completed === plan.length && outcomes.PASSED > 0 &&
  Object.keys(outcomes).every(status => status === 'PASSED');
console.log(JSON.stringify({ status: passed ? 'passed' : 'failed', cases: completed, outcomes }));
