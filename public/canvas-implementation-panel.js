import { formatReviewTime, policyTarget, request, ui, work } from './canvas-context.js';
import { navigationState, policyState, workspaceState } from './canvas-state.js';

export function createTests({ policyCommands }) {
  const implementationDialog = ui['implementation-dialog'];
  let implementationRequest;
  let productOverview;
  const productTestNames = { node: 'Node.js 연결 검증', cucumber: 'Cucumber' };
  const noProductTest = '제품 테스트 미연결';
  const productTestLabels = { passed: '제품 테스트 통과', failed: '제품 테스트 실패',
    unverified: '제품 테스트 미실행', unavailable: '제품 테스트 실행 불가', error: '제품 테스트 실행 오류' };

  function productTestTargets(frameId) {
    if (!navigationState.frames.has(frameId)) return [];
    const record = work(frameId);
    const workspacePolicy = policyCommands.currentDraft(frameId) ? { policyId: 'workspace:draft', digest: record.draft.digest } :
      record.active?.draft && { policyId: 'workspace:approved', digest: record.active.draft.digest };
    return [
      ...(workspacePolicy ? [{ frameId, ...workspacePolicy }] : []),
      ...policyCommands.framePolicies(frameId).map(({ id }) => ({ frameId, policyId: id })),
    ];
  }

  function missingProductTests({ evidence, scenarios = [] }) {
    const connected = new Set(evidence.filter(entry => !entry.historical && entry.productTests.length).map(entry => entry.scenario));
    return scenarios.filter(name => !connected.has(name));
  }

  function productTestSummary(reports) {
    const registered = reports.flatMap(report => report.evidence.filter(entry => !entry.historical).flatMap(entry => entry.productTests));
    const reconnect = reports.some(report => report.needsReconnection);
    if (!registered.length) return noProductTest + (reconnect ? ' · 정책 변경 후 재연결 필요' : '');
    const missing = reports.flatMap(missingProductTests).length;
    if (!missing && !reconnect && registered.every(test => test.status === 'passed' && !test.lastAttempt)) return productTestLabels.passed;
    const statuses = new Set(registered.flatMap(test => [
      test.unavailableReason && test.status === 'unverified' ? 'unavailable' : test.status,
      ...(test.lastAttempt ? ['error'] : []),
    ]));
    statuses.delete('passed');
    const parts = Object.entries(productTestLabels).flatMap(([status, label]) => statuses.has(status) ? [label] : []);
    if (missing || reconnect) parts.push(noProductTest + (reconnect ? ' · 정책 변경 후 재연결 필요' : ''));
    return parts.join(' · ');
  }

  function renderProductTestOverview() {
    const targets = productTestTargets(navigationState.selected);
    const key = JSON.stringify([workspaceState.state.revision, targets]);
    if (productOverview?.key === key) return;
    productOverview?.controller.abort();
    const controller = new AbortController();
    productOverview = { key, controller };
    const status = ui['overview-product-tests'];
    ui['open-product-tests'].hidden = !targets.length;
    status.textContent = targets.length ? '제품 테스트 상태 확인 중' : noProductTest;
    if (!targets.length) return;
    void Promise.all(targets.map(target => request('/api/policy-implementation', target, controller.signal)))
      .then(reports => { if (!controller.signal.aborted) status.textContent = productTestSummary(reports); })
      .catch(() => { if (!controller.signal.aborted) status.textContent = '제품 테스트 상태 확인 불가'; });
  }

  function refreshProductTestOverview() {
    productOverview?.controller.abort();
    productOverview = undefined;
    if (navigationState.tab === 'screen') renderProductTestOverview();
  }

  function renderProductTest(test, entry, target, context) {
    const section = document.createElement('section');
    section.className = 'implementation-test';
    const title = document.createElement('h5');
    title.textContent = productTestNames[test.kind];
    section.append(title);
    if (!entry.historical) {
      const status = document.createElement('p');
      status.className = 'screen-notes';
      status.textContent = [productTestLabels[test.status], test.version && '버전 ' + test.version.slice(0, 8),
        test.checkedAt && formatReviewTime(test.checkedAt)].filter(Boolean).join(' · ');
      if (test.version) status.title = test.version;
      status.dataset.result = test.status;
      section.append(status);
      const result = test.kind === 'cucumber' && entry.cucumber?.result;
      if (result) {
        const counts = document.createElement('p');
        counts.className = 'screen-notes';
        counts.textContent = result.cases + '개 사례 · ' + (result.outcomes.PASSED ?? 0) + '개 단계 통과';
        section.append(counts);
      }
      if (test.kind === 'cucumber' && entry.cucumber?.legacy) {
        const legacy = document.createElement('p');
        legacy.className = 'screen-notes';
        legacy.textContent = '이전 방식으로 실행한 기록입니다 · Cucumber 테스트를 다시 실행해 주세요';
        section.append(legacy);
      }
      if (test.unavailableReason) {
        const reason = document.createElement('p');
        reason.className = 'screen-notes';
        reason.textContent = '실행 불가 · ' + test.unavailableReason;
        section.append(reason);
      }
      if (test.lastAttempt) {
        const attempt = document.createElement('p');
        attempt.className = 'screen-notes';
        attempt.dataset.result = 'failed';
        attempt.textContent = [productTestLabels.error, test.lastAttempt.message,
          test.lastAttempt.version !== test.version && test.lastAttempt.version ? '실행 당시 버전 ' + test.lastAttempt.version.slice(0, 8) : '',
          formatReviewTime(test.lastAttempt.at)].filter(Boolean).join(' · ');
        section.append(attempt);
      }
      if (test.kind === 'node' && !test.unavailableReason) {
        const cli = document.createElement('code');
        cli.className = 'implementation-cli';
        cli.textContent = 'npm exec -- policy-canvas verify-implementation --project ' + workspaceState.activeProjectId;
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
          '정책 ' + result.policyDigest.slice(0, 8), formatReviewTime(result.checkedAt)].join(' · ');
        item.title = result.version;
        list.append(item);
      }
      details.append(label, list);
      section.append(details);
    }
    return section;
  }

  function renderImplementation(entry, target, context) {
    const article = document.createElement('article');
    article.className = 'implementation-scenario';
    const title = document.createElement('h4');
    title.textContent = entry.scenario;
    article.append(title);
    if (entry.historical || !entry.productTests.length) {
      const status = document.createElement('p');
      status.className = 'screen-notes';
      status.textContent = noProductTest + (entry.historical ? ' · 정책 변경 후 재연결 필요' : '');
      article.append(status);
    }
    for (const test of entry.productTests) article.append(renderProductTest(test, entry, target, context));
    if (entry.policyFile) {
      const policyFile = document.createElement('p');
      policyFile.className = 'screen-notes';
      policyFile.textContent = '정책 파일 · ' + entry.policyFile;
      article.append(policyFile);
    }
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

  function showProductTests(context) {
    ui['implementation-status'].textContent = productTestSummary(context.reports);
    ui['implementation-evidence'].replaceChildren(...context.reports.map((report, index) => {
      const entries = [...report.evidence, ...missingProductTests(report)
        .filter(name => !report.evidence.some(entry => entry.scenario === name))
        .map(scenario => ({ scenario, productTests: [], implementation: [], checks: [] }))];
      const section = document.createElement('section');
      section.className = 'implementation-policy';
      const heading = document.createElement('h3');
      heading.textContent = report.title;
      section.append(heading, ...entries.map(entry => renderImplementation(entry, context.targets[index], context)));
      if (report.needsCompletion && !report.evidence.some(entry => !entry.historical && entry.productTests.length)) {
        const reason = document.createElement('p');
        reason.className = 'screen-notes';
        reason.textContent = '제품 코드와 테스트를 연결하고 개발 완료를 기록해 주세요.';
        section.append(reason);
      }
      return section;
    }));
  }

  async function runProductTest(context, target, scenario, trigger) {
    const { signal } = context;
    if (context.running || signal.aborted) return;
    context.running = true;
    const buttons = ui['implementation-evidence'].querySelectorAll('button[data-run-scenario]');
    for (const button of buttons) button.disabled = true;
    const status = ui['implementation-run-status'];
    status.textContent = 'Cucumber 테스트 실행 중';
    status.classList.remove('error');
    const policyIndex = context.targets.indexOf(target);
    try {
      try {
        context.reports[policyIndex] = await request('/api/policy-implementation/run', { ...target, scenario }, signal);
        status.textContent = '';
      } catch (error) {
        if (signal.aborted) return;
        status.textContent = productTestLabels.error + ' · ' + error.message;
        status.classList.add('error');
        context.reports[policyIndex] = await request('/api/policy-implementation', target, signal)
          .catch(() => context.reports[policyIndex]);
      }
      if (signal.aborted) return;
      showProductTests(context);
      refreshProductTestOverview();
      const controls = ui['implementation-evidence'].children[policyIndex]?.querySelectorAll('button[data-run-scenario]');
      ([...(controls ?? [])].find(button => button.dataset.runScenario === scenario) ?? ui['close-implementation']).focus();
    } finally {
      context.running = false;
      if (trigger.isConnected) for (const button of buttons) button.disabled = false;
    }
  }

  async function openImplementation(targets) {
    if (!targets.length || implementationDialog.open) return;
    implementationRequest?.abort();
    const controller = new AbortController();
    implementationRequest = controller;
    const status = ui['implementation-status'];
    ui['implementation-evidence'].replaceChildren();
    ui['implementation-run-status'].textContent = '';
    ui['implementation-run-status'].classList.remove('error');
    status.textContent = '연결된 구현과 테스트를 불러오고 있습니다.';
    implementationDialog.showModal();
    try {
      const { signal } = controller;
      const reports = await Promise.all(targets.map(target => request('/api/policy-implementation', target, signal)));
      if (!signal.aborted) showProductTests({ targets, reports, signal, running: false });
    } catch (error) {
      if (!controller.signal.aborted) status.textContent = error.message;
    }
  }

  function mount() {
    ui['open-product-tests'].addEventListener('click', () => { void openImplementation(productTestTargets(navigationState.selected)); });

    ui['open-linked-implementation'].addEventListener('click', () => {
      const frameId = policyTarget();
      const record = work(frameId);
      const accepted = policyCommands.approved(frameId) ? record.draft : record.active?.draft;
      void openImplementation([{ frameId, policyId: policyState.policyId, digest: accepted?.digest }]);
    });

    ui['open-draft-implementation'].addEventListener('click', () => {
      const frameId = policyTarget();
      void openImplementation([{ frameId, policyId: 'workspace:draft', digest: work(frameId).draft?.digest }]);
    });

    ui['close-implementation'].addEventListener('click', () => implementationDialog.close());

    implementationDialog.addEventListener('close', () => {
      if (implementationDialog.open) return;
      implementationRequest?.abort();
      refreshProductTestOverview();
    });
  }

  return { mount, refreshProductTestOverview, renderProductTestOverview };
}
