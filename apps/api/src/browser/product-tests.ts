import type { ImplementationEvidence, policyImplementationResponse, ProductTestEvidence } from '../../../../lib/policy-implementation.mjs';

type ProductTestTarget = { frameId: string; policyId: string; digest?: string };
type ProductTestReport = ReturnType<typeof policyImplementationResponse> & { title: string; needsCompletion: boolean };

type EvidenceView = Pick<ImplementationEvidence, 'scenario' | 'productTests' | 'implementation' | 'checks'>
  & Partial<Pick<ImplementationEvidence, 'policyFile' | 'historical' | 'cucumber'>>;

type Context = { targets: ProductTestTarget[]; reports: ProductTestReport[]; signal: AbortSignal; running: boolean };

type Host = {
  dialog: HTMLDialogElement;
  openButton: HTMLButtonElement;
  closeButton: HTMLButtonElement;
  overviewStatus: HTMLElement;
  status: HTMLElement;
  runStatus: HTMLElement;
  evidence: HTMLElement;
  loadReport: (target: ProductTestTarget, signal: AbortSignal) => Promise<ProductTestReport>;
  runScenario: (target: ProductTestTarget & { scenario: string }, signal: AbortSignal) => Promise<ProductTestReport>;
  targets: () => ProductTestTarget[];
  revision: () => number;
  isScreenTab: () => boolean;
  projectId: () => string | undefined;
  formatTime: (value: string) => string;
};

const productTestNames = { node: 'Node.js 연결 검증', cucumber: 'Cucumber' };
const noProductTest = '제품 테스트 미연결';
const productTestLabels = { passed: '제품 테스트 통과', failed: '제품 테스트 실패',
  unverified: '제품 테스트 미실행', unavailable: '제품 테스트 실행 불가', error: '제품 테스트 실행 오류' };

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function missingProductTests({ evidence, scenarios = [] }: ProductTestReport) {
  const connected = new Set(evidence.filter(entry => !entry.historical && entry.productTests.length).map(entry => entry.scenario));
  return scenarios.filter(name => !connected.has(name));
}

function productTestSummary(reports: ProductTestReport[]) {
  const registered = reports.flatMap(report => report.evidence.filter(entry => !entry.historical).flatMap(entry => entry.productTests));
  const reconnect = reports.some(report => report.needsReconnection);
  if (!registered.length) return noProductTest + (reconnect ? ' · 정책 변경 후 재연결 필요' : '');
  const missing = reports.flatMap(missingProductTests).length;
  if (!missing && !reconnect && registered.every(test => test.status === 'passed' && !test.lastAttempt)) return productTestLabels.passed;
  const statuses = new Set<string>(registered.flatMap(test => [
    test.unavailableReason && test.status === 'unverified' ? 'unavailable' : test.status,
    ...(test.lastAttempt ? ['error'] : []),
  ]));
  statuses.delete('passed');
  const parts = Object.entries(productTestLabels).flatMap(([status, label]) => statuses.has(status) ? [label] : []);
  if (missing || reconnect) parts.push(noProductTest + (reconnect ? ' · 정책 변경 후 재연결 필요' : ''));
  return parts.join(' · ');
}

export function setupProductTests(host: Host) {
  let implementationRequest: AbortController | undefined;
  let overview: { key: string; controller: AbortController } | undefined;

  function renderOverview() {
    const targets = host.targets();
    const key = JSON.stringify([host.revision(), targets]);
    if (overview?.key === key) return;
    overview?.controller.abort();
    const controller = new AbortController();
    overview = { key, controller };
    const status = host.overviewStatus;
    host.openButton.hidden = !targets.length;
    status.textContent = targets.length ? '제품 테스트 상태 확인 중' : noProductTest;
    if (!targets.length) return;
    void Promise.all(targets.map(target => host.loadReport(target, controller.signal)))
      .then(reports => { if (!controller.signal.aborted) status.textContent = productTestSummary(reports); })
      .catch(() => { if (!controller.signal.aborted) status.textContent = '제품 테스트 상태 확인 불가'; });
  }

  function refreshOverview() {
    overview?.controller.abort();
    overview = undefined;
    if (host.isScreenTab()) renderOverview();
  }

  function note(text: string, result?: string) {
    const element = document.createElement('p');
    element.className = 'screen-notes';
    element.textContent = text;
    if (result) element.dataset.result = result;
    return element;
  }

  function renderProductTest(test: ProductTestEvidence, entry: EvidenceView, target: ProductTestTarget, context: Context) {
    const section = document.createElement('section');
    section.className = 'implementation-test';
    const title = document.createElement('h5');
    title.textContent = productTestNames[test.kind];
    section.append(title);
    if (!entry.historical) {
      const status = note([productTestLabels[test.status], test.version && '버전 ' + test.version.slice(0, 8),
        test.checkedAt && host.formatTime(test.checkedAt)].filter(Boolean).join(' · '));
      if (test.version) status.title = test.version;
      status.dataset.result = test.status;
      section.append(status);
      const result = test.kind === 'cucumber' && entry.cucumber?.result;
      if (result) {
        section.append(note(result.cases + '개 사례 · ' + (result.outcomes.PASSED ?? 0) + '개 단계 통과'));
      }
      if (test.unavailableReason) section.append(note('실행 불가 · ' + test.unavailableReason));
      if (test.lastAttempt) {
        section.append(note([productTestLabels.error, test.lastAttempt.message,
          test.lastAttempt.version !== test.version && test.lastAttempt.version ? '실행 당시 버전 ' + test.lastAttempt.version.slice(0, 8) : '',
          host.formatTime(test.lastAttempt.at)].filter(Boolean).join(' · '), 'failed'));
      }
      if (test.kind === 'node' && !test.unavailableReason) {
        const cli = document.createElement('code');
        cli.className = 'implementation-cli';
        cli.textContent = 'npm exec -- policy-canvas verify-implementation --project ' + host.projectId();
        section.append(cli);
      }
      if (test.runnable) {
        const run = document.createElement('button');
        run.type = 'button';
        run.className = 'secondary';
        run.textContent = 'Cucumber 테스트 실행';
        run.dataset.runScenario = entry.scenario;
        run.addEventListener('click', () => { void runProductTest(context, target, entry.scenario, run); });
        section.append(run);
      }
    }
    if (test.previous.length) {
      const details = document.createElement('details');
      const label = document.createElement('summary');
      label.textContent = '이전 버전 · ' + test.previous.length + '건';
      const list = document.createElement('ul');
      list.className = 'implementation-checks';
      for (const result of test.previous) {
        const item = document.createElement('li');
        item.textContent = ['이전 버전', productTestLabels[result.status], '테스트 ' + result.version.slice(0, 8),
          '정책 ' + result.policyDigest.slice(0, 8), host.formatTime(result.checkedAt)].join(' · ');
        item.title = result.version;
        list.append(item);
      }
      details.append(label, list);
      section.append(details);
    }
    return section;
  }

  function renderImplementation(entry: EvidenceView, target: ProductTestTarget, context: Context) {
    const article = document.createElement('article');
    article.className = 'implementation-scenario';
    const title = document.createElement('h4');
    title.textContent = entry.scenario;
    article.append(title);
    if (entry.historical || !entry.productTests.length) {
      article.append(note(noProductTest + (entry.historical ? ' · 정책 변경 후 재연결 필요' : '')));
    }
    for (const test of entry.productTests) article.append(renderProductTest(test, entry, target, context));
    if (entry.policyFile) article.append(note('정책 파일 · ' + entry.policyFile));
    if (entry.implementation.length) {
      const codeSection = document.createElement('details');
      const label = document.createElement('summary');
      label.textContent = '구현 코드';
      codeSection.append(label);
      for (const ref of entry.implementation) {
        const details = document.createElement('details');
        const summary = document.createElement('summary');
        const path = document.createElement('code');
        path.textContent = ref.path + ':' + ref.line;
        summary.append(path);
        if (ref.description) summary.append(' · ' + ref.description);
        const pre = document.createElement('pre');
        pre.tabIndex = 0;
        const code = document.createElement('code');
        code.textContent = ref.excerpt;
        pre.append(code);
        details.append(summary, pre);
        codeSection.append(details);
        if (ref.change) {
          const diff = document.createElement('details');
          const diffLabel = document.createElement('summary');
          diffLabel.textContent = (ref.change.kind === 'added' ? '추가된 파일 · ' : '코드 변경분 · ') + ref.path;
          const content = document.createElement('pre');
          content.tabIndex = 0;
          content.textContent = ref.change.diff + (ref.change.truncated ? '\n… 나머지 변경은 저장소에서 확인할 수 있습니다.' : '');
          diff.append(diffLabel, content);
          codeSection.append(diff);
        }
      }
      article.append(codeSection);
    }
    if (entry.checks.length) {
      const checks = document.createElement('ul');
      checks.className = 'implementation-checks';
      checks.setAttribute('aria-label', '연결된 테스트');
      for (const check of entry.checks) {
        const item = document.createElement('li');
        item.textContent = check.path + ' · ' + check.test;
        checks.append(item);
      }
      article.append(checks);
    }
    return article;
  }

  function show(context: Context) {
    host.status.textContent = productTestSummary(context.reports);
    host.evidence.replaceChildren(...context.reports.map((report, index) => {
      const target = context.targets[index];
      const entries: EvidenceView[] = [...report.evidence, ...missingProductTests(report)
        .filter(name => !report.evidence.some(entry => entry.scenario === name))
        .map(scenario => ({ scenario, productTests: [], implementation: [], checks: [] }))];
      const section = document.createElement('section');
      section.className = 'implementation-policy';
      const heading = document.createElement('h3');
      heading.textContent = report.title;
      section.append(heading, ...(target ? entries.map(entry => renderImplementation(entry, target, context)) : []));
      if (report.needsCompletion && !report.evidence.some(entry => !entry.historical && entry.productTests.length)) {
        section.append(note('제품 코드와 테스트를 연결하고 개발 완료를 기록해 주세요.'));
      }
      return section;
    }));
  }

  async function runProductTest(context: Context, target: ProductTestTarget, scenario: string, trigger: HTMLElement) {
    const { signal } = context;
    if (context.running || signal.aborted) return;
    context.running = true;
    const buttons = host.evidence.querySelectorAll<HTMLButtonElement>('button[data-run-scenario]');
    for (const button of buttons) button.disabled = true;
    const status = host.runStatus;
    status.textContent = 'Cucumber 테스트 실행 중';
    status.classList.remove('error');
    const policyIndex = context.targets.indexOf(target);
    try {
      try {
        context.reports[policyIndex] = await host.runScenario({ ...target, scenario }, signal);
        status.textContent = '';
      } catch (error) {
        if (signal.aborted) return;
        status.textContent = productTestLabels.error + ' · ' + messageOf(error);
        status.classList.add('error');
        const refreshed = await host.loadReport(target, signal).catch(() => undefined);
        if (refreshed) context.reports[policyIndex] = refreshed;
      }
      if (signal.aborted) return;
      show(context);
      refreshOverview();
      const controls = host.evidence.children[policyIndex]?.querySelectorAll<HTMLElement>('button[data-run-scenario]');
      ([...(controls ?? [])].find(button => button.dataset.runScenario === scenario) ?? host.closeButton).focus();
    } finally {
      context.running = false;
      if (trigger.isConnected) for (const button of buttons) button.disabled = false;
    }
  }

  async function open(targets: ProductTestTarget[]) {
    if (!targets.length || host.dialog.open) return;
    implementationRequest?.abort();
    const controller = new AbortController();
    implementationRequest = controller;
    const status = host.status;
    host.evidence.replaceChildren();
    host.runStatus.textContent = '';
    host.runStatus.classList.remove('error');
    status.textContent = '연결된 구현과 테스트를 불러오고 있습니다.';
    host.dialog.showModal();
    try {
      const { signal } = controller;
      const reports = await Promise.all(targets.map(target => host.loadReport(target, signal)));
      if (!signal.aborted) show({ targets, reports, signal, running: false });
    } catch (error) {
      if (!controller.signal.aborted) status.textContent = messageOf(error);
    }
  }

  host.openButton.addEventListener('click', () => { void open(host.targets()); });
  host.closeButton.addEventListener('click', () => host.dialog.close());
  host.dialog.addEventListener('close', () => {
    if (host.dialog.open) return;
    implementationRequest?.abort();
    refreshOverview();
  });

  return { renderOverview, refreshOverview, open };
}
