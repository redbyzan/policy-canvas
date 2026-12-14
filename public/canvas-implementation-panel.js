import { formatReviewTime, policyTarget, request, ui, work } from './canvas-context.js';
import { navigationState, policyState, workspaceState } from './canvas-state.js';
import { setupProductTests } from './product-tests.js';

export function createTests({ policyCommands }) {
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

  let productTests;

  function mount() {
    productTests = setupProductTests({
      dialog: ui['implementation-dialog'], openButton: ui['open-product-tests'], closeButton: ui['close-implementation'],
      overviewStatus: ui['overview-product-tests'], status: ui['implementation-status'],
      runStatus: ui['implementation-run-status'], evidence: ui['implementation-evidence'],
      loadReport: (target, signal) => request('/api/policy-implementation', target, signal),
      runScenario: (target, signal) => request('/api/policy-implementation/run', target, signal),
      targets: () => productTestTargets(navigationState.selected), revision: () => workspaceState.state.revision,
      isScreenTab: () => navigationState.tab === 'screen', projectId: () => workspaceState.activeProjectId, formatTime: formatReviewTime,
    });

    ui['open-linked-implementation'].addEventListener('click', () => {
      const frameId = policyTarget();
      const record = work(frameId);
      const accepted = policyCommands.approved(frameId) ? record.draft : record.active?.draft;
      void productTests.open([{ frameId, policyId: policyState.policyId, digest: accepted?.digest }]);
    });

    ui['open-draft-implementation'].addEventListener('click', () => {
      const frameId = policyTarget();
      void productTests.open([{ frameId, policyId: 'workspace:draft', digest: work(frameId).draft?.digest }]);
    });
  }

  return {
    mount,
    renderOverview: () => productTests.renderOverview(),
    refreshOverview: () => productTests.refreshOverview(),
  };
}
