import { mountProductTestOverview, mountProductTests, productTestLabels, noProductTest, productTestSummary } from './canvas-react/canvas.js';
import { formatReviewTime, policyTarget, request, ui, work } from './canvas-context.js';
import { navigationState, policyState, workspaceState } from './canvas-state.js';
import type { ProductTestOverviewState, ProductTestReport, ProductTestViews } from '@policy-canvas/contracts/canvas';

type Target = { frameId: string; policyId?: string; digest?: string };
type TestsContext = { targets: Target[]; reports: ProductTestReport[]; controller: AbortController; running: boolean };
type TestsOptions = {
  policyCommands: {
    currentDraft: (frameId?: string) => boolean;
    framePolicies: (frameId: string | undefined) => { id: string }[];
    approved: (frameId?: string) => boolean;
  };
};

export function createTests({ policyCommands }: TestsOptions) {
  const implementationDialog = ui['implementation-dialog'] as HTMLDialogElement;
  let productOverview: { key: string; controller: AbortController } | undefined;
  let setOverview!: (state: ProductTestOverviewState) => void;
  let implementationContext: TestsContext | undefined;
  let views!: ProductTestViews;

  function productTestTargets(frameId: string | undefined): Target[] {
    if (frameId === undefined || !navigationState.frames.has(frameId)) return [];
    const record = work(frameId);
    const workspacePolicy = policyCommands.currentDraft(frameId) ? { policyId: 'workspace:draft', digest: record.draft?.digest } :
      record.active?.draft && { policyId: 'workspace:approved', digest: record.active.draft.digest };
    return [
      ...(workspacePolicy ? [{ frameId, ...workspacePolicy }] : []),
      ...policyCommands.framePolicies(frameId).map(({ id }) => ({ frameId, policyId: id })),
    ];
  }

  function fetchReport(target: Target, signal: AbortSignal) {
    return request<ProductTestReport>('/api/policy-implementation', target, signal);
  }

  function renderProductTestOverview() {
    const targets = productTestTargets(navigationState.selected);
    const key = JSON.stringify([workspaceState.state.revision, targets]);
    if (productOverview?.key === key) return;
    productOverview?.controller.abort();
    const controller = new AbortController();
    productOverview = { key, controller };
    setOverview({ available: targets.length > 0, status: targets.length ? '제품 테스트 상태 확인 중' : noProductTest });
    if (!targets.length) return;
    void Promise.all(targets.map(target => fetchReport(target, controller.signal)))
      .then(reports => { if (!controller.signal.aborted) setOverview({ status: productTestSummary(reports) }); })
      .catch(() => { if (!controller.signal.aborted) setOverview({ status: '제품 테스트 상태 확인 불가' }); });
  }

  function refreshProductTestOverview() {
    productOverview?.controller.abort();
    productOverview = undefined;
    if (navigationState.tab === 'screen') renderProductTestOverview();
  }

  async function runProductTest(context: TestsContext, policyIndex: number, scenario: string) {
    const { signal } = context.controller;
    const isOpen = () => implementationDialog.open && context === implementationContext && !signal.aborted;
    if (context.running || !isOpen()) return;
    const target = context.targets[policyIndex];
    const previous = context.reports[policyIndex];
    if (!target || !previous) return;
    context.running = true;
    views.setRunning(true);
    views.setRunStatus('Cucumber 테스트 실행 중');
    try {
      try {
        context.reports[policyIndex] = await request<ProductTestReport>('/api/policy-implementation/run', { ...target, scenario }, signal);
        if (isOpen()) views.setRunStatus('');
      } catch (error) {
        if (!isOpen()) return;
        views.setRunStatus(productTestLabels.error + ' · ' + (error instanceof Error ? error.message : String(error)), true);
        context.reports[policyIndex] = await fetchReport(target, signal)
          .catch(() => previous);
      }
      if (!isOpen()) return;
      showProductTests(context);
      refreshProductTestOverview();
    } finally {
      context.running = false;
      if (isOpen()) views.setRunning(false);
    }
    if (isOpen()) views.focusRun(policyIndex, scenario, ui['close-implementation']!);
  }

  function showProductTests(context: TestsContext) {
    views.setStatus(productTestSummary(context.reports));
    views.show(context.reports, workspaceState.activeProjectId ?? '');
  }

  async function openImplementation(targets: Target[]) {
    if (!targets.length || implementationDialog.open) return;
    implementationContext?.controller.abort();
    const controller = new AbortController();
    const context: TestsContext = { targets, reports: [], controller, running: false };
    implementationContext = context;
    views.clear();
    views.setStatus('연결된 구현과 테스트를 불러오고 있습니다.');
    implementationDialog.showModal();
    try {
      context.reports = await Promise.all(targets.map(target => fetchReport(target, controller.signal)));
      if (implementationDialog.open && !controller.signal.aborted) showProductTests(context);
    } catch (error) {
      if (implementationDialog.open && !controller.signal.aborted) views.setStatus((error instanceof Error ? error.message : String(error)));
    }
  }

  function mount() {
    views = mountProductTests({
      status: ui['implementation-status']!, runStatus: ui['implementation-run-status']!, evidence: ui['implementation-evidence']!,
      formatTime: formatReviewTime,
      onRun: (policyIndex, scenario) => { if (implementationContext) void runProductTest(implementationContext, policyIndex, scenario); },
    });
    setOverview = mountProductTestOverview(ui['product-test-overview-slot']!, () => {
      void openImplementation(productTestTargets(navigationState.selected));
    });

    ui['open-linked-implementation']!.addEventListener('click', () => {
      const frameId = policyTarget();
      if (frameId === undefined) return;
      const record = work(frameId);
      const accepted = policyCommands.approved(frameId) ? record.draft : record.active?.draft;
      void openImplementation([{ frameId, policyId: policyState.policyId, digest: accepted?.digest }]);
    });

    ui['open-draft-implementation']!.addEventListener('click', () => {
      const frameId = policyTarget();
      if (frameId === undefined) return;
      void openImplementation([{ frameId, policyId: 'workspace:draft', digest: work(frameId).draft?.digest }]);
    });

    ui['close-implementation']!.addEventListener('click', () => implementationDialog.close());

    implementationDialog.addEventListener('close', () => {
      if (implementationDialog.open) return;
      implementationContext?.controller.abort();
      implementationContext = undefined;
      views.setRunning(false);
      refreshProductTestOverview();
    });
  }

  return { mount, refreshProductTestOverview, renderProductTestOverview };
}
