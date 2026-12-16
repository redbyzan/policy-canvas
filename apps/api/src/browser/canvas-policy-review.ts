import { mountPolicyApproval, mountPolicyReader } from './canvas-react/canvas.js';
import {
  boardAction,
  conversationLibrary,
  copyText,
  dialogueTarget,
  notice,
  policyTarget,
  projectUrl,
  request,
  reviewLinkDigest,
  reviewLinkScreen,
  ui,
  work,
} from './canvas-context.js';
import { activity, conversationState, navigationState, policyState, workspaceState } from './canvas-state.js';

import type { ParsedPolicy, PolicyApprovalState, PolicyInspection } from '../../../../lib/canvas-policy-review.mjs';
import type { PolicySource } from '../../../../lib/policy.mjs';
import type { Workspace } from '../workspace.js';

type ReviewOptions = {
  composerCommands: { renderComposer: () => void };
  conversationsCommands: {
    saveHistoryPosition: () => void;
    restoreHistoryPosition: () => void;
    conversationKey: (id: string | undefined, editing: boolean) => string;
  };
  navigationCommands: { updatePanelHeading: () => void };
  policyCommands: {
    currentDraft: (id: string | undefined) => boolean;
    approved: (id: string | undefined) => boolean;
    declined: (id: string | undefined) => boolean;
    activePolicy: (id: string | undefined) => PolicySource | undefined;
    viewableDraftSource: (id?: string) => string | undefined;
    readingPolicy: () => PolicySource | undefined;
  };
  previewCommands: { runExample: (scenario: string, frameId?: string) => void };
  shellCommands: { perform: (message: string, action: () => Promise<void>) => Promise<void> };
};

const el = (id: string) => ui[id]!;

export function createReview({
  composerCommands,
  conversationsCommands,
  navigationCommands,
  policyCommands,
  previewCommands,
  shellCommands,
}: ReviewOptions) {
  function changedReviewLink(id: string | undefined) {
    return id === reviewLinkScreen && /^[a-f0-9]{64}$/.test(reviewLinkDigest ?? '') &&
      work(id).draft?.digest !== reviewLinkDigest;
  }

  const dialog = ui['gherkin-document'] as HTMLDialogElement;
  let policyDocuments: ReturnType<typeof mountPolicyReader>;
  let approval: ReturnType<typeof mountPolicyApproval> | undefined;
  let pendingApproval = { hidden: true, disabled: true };

  // The composer owns visibility/disabled; React owns the button.
  function setApproval(next: PolicyApprovalState) {
    pendingApproval = next;
    approval?.set(next);
  }

  function openPolicyDocument(...args: Parameters<typeof policyDocuments.open>) { return policyDocuments.open(...args); }
  function setInlinePolicy(id: string, source?: string) { return policyDocuments.setInline(el(id), source); }

  function setDraftReview(open: boolean) {
    if (open) conversationsCommands.saveHistoryPosition();
    const frameId = dialogueTarget();
    policyState.reviewFrame = open ? frameId : undefined;
    navigationCommands.updatePanelHeading();
    composerCommands.renderComposer();
    if (open) el('ai-draft-title').focus({ preventScroll: true });
    else conversationsCommands.restoreHistoryPosition();
  }

  function inspectionFor(id = policyTarget()) {
    if (policyState.inspection && policyState.inspection.frameId === id && policyState.inspection.revision === workspaceState.state.revision &&
        policyState.inspection.digest === work(id).draft?.digest) return policyState.inspection;
  }

  // A current, pending, matching ?draft= link opens the reading surface once; it never approves.
  function openLinkedReview(frameId: string | undefined) {
    if (!/^[a-f0-9]{64}$/.test(reviewLinkDigest ?? '') || changedReviewLink(frameId)) return;
    const { draft } = work(frameId);
    if (!draft || draft.digest !== reviewLinkDigest || !policyCommands.currentDraft(frameId) || (policyCommands.approved(frameId) || policyCommands.declined(frameId))) return;
    queueMicrotask(() => inspectDraft(frameId, false, el('read-draft')));
  }

  async function inspectDraft(frameId: string | undefined, inReview = false, documentTrigger?: HTMLElement) {
    const { draft } = work(frameId);
    if (frameId === undefined || activity.busy || !draft || !policyCommands.currentDraft(frameId) || policyCommands.approved(frameId) || policyCommands.declined(frameId) || changedReviewLink(frameId)) return;
    const showDocument = (viewed: PolicyInspection) => {
      if (documentTrigger && navigationState.tab === 'policy' && policyTarget() === frameId && !dialog.open) {
        openPolicyDocument(draft.title, viewed.source, documentTrigger, viewed);
      }
    };
    if (!documentTrigger && inspectionFor(frameId)) return;
    const revision = workspaceState.state.revision;
    policyState.inspectionFailure = undefined;
    let read: PolicyInspection | undefined;
    await shellCommands.perform('', async () => {
      try {
        const viewed = await request<Pick<PolicyInspection, 'source' | 'inspection'>>('/api/inspect-draft', { frameId, digest: draft.digest });
        policyState.inspection = read = { ...viewed, frameId, revision, digest: draft.digest };
      } catch (error) {
        if (!inReview) throw error;
        const message = error instanceof TypeError ? '연결을 확인한 뒤 정책을 다시 열어 주세요.' : error instanceof Error ? error.message : String(error);
        policyState.inspectionFailure = { frameId, revision, digest: draft.digest, message };
      }
    });
    if (read && inspectionFor(frameId) === read) showDocument(read);
  }

  function openDraftDocument(frameId = policyTarget(), trigger = el('read-draft')) {
    return inspectDraft(frameId, false, trigger);
  }

  // Opens the saved draft's Gherkin for reading only; approval stays an explicit user action.
  function openSavedDraftReview(frameId: string) {
    const { draft } = work(frameId);
    if (!draft || activity.busy || dialogueTarget() !== frameId) return false;
    policyState.savedDraft = { frameId, digest: draft.digest };
    policyState.editingFrame = undefined;
    policyState.reviewMode = 'source';
    el('ai-draft-body').scrollTop = 0;
    setDraftReview(true);
    void inspectDraft(frameId, true);
    return true;
  }

  function approveDraft(frameId: string | undefined) {
    const digest = work(frameId).draft?.digest;
    const viewed = inspectionFor(frameId);
    if (!digest || !viewed || changedReviewLink(frameId)) return;
    void shellCommands.perform('선택한 화면의 정책을 승인하고 있습니다.', async () => {
      workspaceState.state = await request<Workspace>('/api/approve', { digest, frameId, inspection: viewed.inspection });
      notice('이 화면에 승인한 정책을 연결했습니다.');
    });
  }

  function mount() {
    policyDocuments = mountPolicyReader({
      dialog, approvedTitle: el('policy-doc-title'), policyTab: el('tab-policy'),
      collapsibleSources: ['pm-source', 'candidate-source', 'previous-source', 'authored-screen-source',
        'ai-draft-base-source', 'handoff-review-gherkin'].map(el),
      parsePolicy: source => request<{ document: ParsedPolicy }>('/api/policy-document', { source }),
      copyText, perform: shellCommands.perform, isBusy: () => activity.busy, inspectionFor,
      frameTitle: frameId => navigationState.frames.get(frameId)?.title ?? '',
      canApprove: frameId => policyCommands.currentDraft(frameId) && !policyCommands.approved(frameId) && !policyCommands.declined(frameId) && !changedReviewLink(frameId),
      approve: async ({ frameId, digest, inspection }) => {
        workspaceState.state = await request<Workspace>('/api/approve', { digest, frameId, inspection });
        if (policyTarget() === frameId && navigationState.tab === 'policy') policyState.policyId = 'workspace:approved';
        notice('이 화면에 승인한 정책을 연결했습니다.');
      },
    });

    el('open-ai-draft').addEventListener('click', () => {
      policyState.reviewMode = 'changes';
      el('ai-draft-body').scrollTop = 0;
      setDraftReview(true);
    });

    el('close-ai-draft').addEventListener('click', () => {
      setDraftReview(false);
      el('open-ai-draft').focus({ preventScroll: true });
    });

    el('read-draft').addEventListener('click', event => void openDraftDocument(policyTarget(), event.currentTarget as HTMLElement));

    el('open-draft-policy-document').addEventListener('click', event => {
      openPolicyDocument(work().draft?.title, policyCommands.viewableDraftSource(), event.currentTarget as HTMLElement);
    });

    el('open-linked-policy-document').addEventListener('click', event => {
      const policy = policyCommands.readingPolicy();
      if (policy) openPolicyDocument(policy.title, policy.markdown, event.currentTarget as HTMLElement);
    });

    el('open-origin-policy').addEventListener('click', event => {
      const origin = work(policyTarget()).sourcePolicy;
      if (origin) openPolicyDocument(origin.title, origin.source, event.currentTarget as HTMLElement);
    });

    el('retry-ai-source').addEventListener('click', () => inspectDraft(dialogueTarget(), true));

    el('ai-source-expand').addEventListener('click', event => {
      openPolicyDocument(ui['ai-draft-title']!.textContent ?? undefined, policyCommands.viewableDraftSource(dialogueTarget()), event.currentTarget as HTMLElement);
    });

    for (const mode of ['changes', 'source', 'preview'] as const) {
      el('ai-show-' + mode).addEventListener('click', () => {
        policyState.reviewMode = mode;
        composerCommands.renderComposer();
        el('ai-draft-body').scrollTop = 0;
        if (mode === 'source') inspectDraft(dialogueTarget(), true);
      });
    }

    el('ai-focus-target').addEventListener('click', () => {
      const id = dialogueTarget();
      if (id === undefined) return;
      if (conversationLibrary) location.assign(projectUrl('/?' + new URLSearchParams({ screen: id })));
      else boardAction('workspace:show-screen', { id });
    });

    el('ai-run-base').addEventListener('click', () => {
      const { scenario, frameId } = el('ai-run-base').dataset;
      if (scenario) previewCommands.runExample(scenario, frameId);
    });

    el('ai-revise').addEventListener('click', () => {
      const id = dialogueTarget();
      const base = policyCommands.approved(id) ? policyCommands.activePolicy(id) : work(id).draft?.base;
      if (base) policyState.revisionBases.set(conversationsCommands.conversationKey(id, false), base);
      setDraftReview(false);
      conversationState.messageGuide = '초안에서 수정할 부분을 적어 주세요.';
      composerCommands.renderComposer();
      el('message').focus({ preventScroll: true });
    });

    approval = mountPolicyApproval({ slot: el('ai-approve-slot'), onApprove: () => approveDraft(dialogueTarget()) });
    approval.set(pendingApproval);
  }

  return {
    changedReviewLink,
    inspectionFor,
    mount,
    openDraftDocument,
    openLinkedReview,
    openPolicyDocument,
    openSavedDraftReview,
    setApproval,
    setInlinePolicy,
  };
}
