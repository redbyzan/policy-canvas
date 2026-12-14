import {
  boardAction,
  conversationLibrary,
  copyText,
  dialogueTarget,
  notice,
  policyTarget,
  projectPath,
  projectUrl,
  request,
  reviewLinkDigest,
  reviewLinkScreen,
  ui,
  work,
} from './canvas-context.js';
import { activity, conversationState, navigationState, policyState, workspaceState } from './canvas-state.js';
import { renderPolicyDocument } from './policy-document.js';
import { setupPolicyReader } from './policy-reader.js';

export function createReview({
  composerCommands,
  conversationsCommands,
  navigationCommands,
  policyCommands,
  previewCommands,
  shellCommands,
  workflowCommands,
}) {
  function changedReviewLink(id) {
    return id === reviewLinkScreen && /^[a-f0-9]{64}$/.test(reviewLinkDigest ?? '') &&
      work(id).draft?.digest !== reviewLinkDigest;
  }

  let policyDocuments;
  const openPolicyDocument = (...args) => policyDocuments.open(...args);
  const setInlinePolicy = (id, source) => policyDocuments.setInline(ui[id], source);

  function setDraftReview(open) {
    if (open) conversationsCommands.saveHistoryPosition();
    const frameId = dialogueTarget();
    policyState.reviewFrame = open ? frameId : undefined;
    navigationCommands.updatePanelHeading();
    composerCommands.renderComposer();
    if (open) ui['ai-draft-title'].focus({ preventScroll: true });
    else conversationsCommands.restoreHistoryPosition();
  }

  function inspectionFor(id = policyTarget()) {
    if (policyState.inspection && policyState.inspection.frameId === id && policyState.inspection.revision === workspaceState.state.revision &&
        policyState.inspection.digest === work(id).draft?.digest) return policyState.inspection;
  }

  // A current, pending, matching ?draft= link opens the reading surface once; it never approves.
  function openLinkedReview(frameId) {
    if (!/^[a-f0-9]{64}$/.test(reviewLinkDigest ?? '') || changedReviewLink(frameId)) return;
    const { draft } = work(frameId);
    if (!draft || draft.digest !== reviewLinkDigest || !policyCommands.currentDraft(frameId) || policyCommands.approved(frameId) || policyCommands.declined(frameId)) return;
    queueMicrotask(() => inspectDraft(frameId, false, ui['read-draft']));
  }

  async function inspectDraft(frameId, inReview = false, documentTrigger) {
    const { draft } = work(frameId);
    if (activity.busy || !draft || !policyCommands.currentDraft(frameId) || policyCommands.approved(frameId) || policyCommands.declined(frameId) || changedReviewLink(frameId)) return;
    const showDocument = viewed => {
      if (documentTrigger && navigationState.tab === 'policy' && policyTarget() === frameId && !ui['gherkin-document'].open) {
        openPolicyDocument(draft.title, viewed.source, documentTrigger, viewed);
      }
    };
    if (!documentTrigger && inspectionFor(frameId)) return;
    const revision = workspaceState.state.revision;
    policyState.inspectionFailure = undefined;
    let read;
    await shellCommands.perform('', async () => {
      try {
        const viewed = await request('/api/inspect-draft', { frameId, digest: draft.digest });
        policyState.inspection = read = { ...viewed, frameId, revision, digest: draft.digest };
      } catch (error) {
        if (!inReview) throw error;
        const message = error instanceof TypeError ? '연결을 확인한 뒤 정책을 다시 열어 주세요.' : error.message;
        policyState.inspectionFailure = { frameId, revision, digest: draft.digest, message };
      }
    });
    if (read && inspectionFor(frameId) === read) showDocument(read);
  }

  function approveDraft(frameId) {
    const digest = work(frameId).draft?.digest;
    const viewed = inspectionFor(frameId);
    if (!digest || !viewed || policyCommands.declined(frameId) || changedReviewLink(frameId)) return;
    void shellCommands.perform('선택한 화면의 정책을 승인하고 있습니다.', async () => {
      workspaceState.state = await request('/api/approve', { digest, frameId, inspection: viewed.inspection });
      notice('이 화면에 승인한 정책을 연결했습니다.');
    });
  }

  function mount() {
    policyDocuments = setupPolicyReader({
      elements: {
        dialog: ui['gherkin-document'], title: ui['gherkin-document-title'], contents: ui['gherkin-document-scroll'],
        closeButton: ui['close-gherkin-document'], copyButton: ui['copy-gherkin-source'], copyStatus: ui['gherkin-copy-status'],
        approvalFooter: ui['gherkin-approval'], approvalMeta: ui['gherkin-approval-meta'], approvalError: ui['gherkin-approval-error'],
        approveButton: ui['approve-in-document'], reloadButton: ui['reload-policy-review'],
        approvedTitle: ui['policy-doc-title'], policyTab: ui['tab-policy'],
      },
      collapsibleSources: ['pm-source', 'candidate-source', 'previous-source', 'authored-screen-source',
        'ai-draft-base-source', 'handoff-review-gherkin'].map(id => ui[id]),
      renderPolicyDocument, parsePolicy: source => request('/api/policy-document', { source }),
      copyText, perform: shellCommands.perform, isBusy: () => activity.busy, inspectionFor,
      frameTitle: frameId => navigationState.frames.get(frameId)?.title ?? '',
      canApprove: frameId => policyCommands.currentDraft(frameId) && !policyCommands.approved(frameId) && !policyCommands.declined(frameId) && !changedReviewLink(frameId),
      approve: async ({ frameId, digest, inspection }) => {
        workspaceState.state = await request('/api/approve', { digest, frameId, inspection });
        if (policyTarget() === frameId && navigationState.tab === 'policy') policyState.policyId = 'workspace:approved';
        notice('이 화면에 승인한 정책을 연결했습니다.');
      },
    });

    ui['open-ai-draft'].addEventListener('click', () => {
      policyState.reviewMode = 'changes';
      ui['ai-draft-body'].scrollTop = 0;
      setDraftReview(true);
    });

    ui['close-ai-draft'].addEventListener('click', () => {
      setDraftReview(false);
      ui['open-ai-draft'].focus({ preventScroll: true });
    });

    ui['read-draft'].addEventListener('click', event => void inspectDraft(policyTarget(), false, event.currentTarget));

    ui['open-draft-policy-document'].addEventListener('click', event => {
      openPolicyDocument(work().draft?.title, policyCommands.viewableDraftSource(), event.currentTarget);
    });

    ui['open-linked-policy-document'].addEventListener('click', event => {
      const policy = policyCommands.readingPolicy();
      if (policy) openPolicyDocument(policy.title, policy.markdown, event.currentTarget);
    });

    ui['open-origin-policy'].addEventListener('click', event => {
      const origin = work(policyTarget()).sourcePolicy;
      if (origin) openPolicyDocument(origin.title, origin.source, event.currentTarget);
    });

    ui['retry-ai-source'].addEventListener('click', () => inspectDraft(dialogueTarget(), true));

    ui['ai-source-expand'].addEventListener('click', event => {
      openPolicyDocument(ui['ai-draft-title'].textContent, policyCommands.viewableDraftSource(dialogueTarget()), event.currentTarget);
    });

    for (const mode of ['changes', 'source', 'preview']) {
      ui['ai-show-' + mode].addEventListener('click', () => {
        policyState.reviewMode = mode;
        composerCommands.renderComposer();
        ui['ai-draft-body'].scrollTop = 0;
        if (mode === 'source') inspectDraft(dialogueTarget(), true);
      });
    }

    ui['ai-focus-target'].addEventListener('click', () => {
      if (conversationLibrary) location.assign(projectUrl('/?' + new URLSearchParams({ screen: dialogueTarget() })));
      else boardAction('workspace:show-screen', { id: dialogueTarget() });
    });

    ui['ai-run-base'].addEventListener('click', () => {
      const { scenario, frameId } = ui['ai-run-base'].dataset;
      previewCommands.runExample(scenario, frameId);
    });

    ui['ai-revise'].addEventListener('click', () => {
      const id = dialogueTarget();
      const base = policyCommands.approved(id) ? policyCommands.activePolicy(id) : work(id).draft?.base;
      if (base) policyState.revisionBases.set(conversationsCommands.conversationKey(id, false), base);
      setDraftReview(false);
      conversationState.messageGuide = '초안에서 수정할 부분을 적어 주세요.';
      composerCommands.renderComposer();
      ui.message.focus({ preventScroll: true });
    });

    ui['ai-approve'].addEventListener('click', () => approveDraft(dialogueTarget()));
  }

  function renderReviewStatus() {
    const id = policyTarget();
    const frame = navigationState.frames.get(id);
    const record = work();
    const draft = record.draft;
    const valid = policyCommands.currentDraft();
    const editing = Boolean(frame && policyState.editingFrame === id);
    const confirmed = policyCommands.approved();
    const rejected = policyCommands.declined();
    const staleLink = changedReviewLink(id);
    ui['read-draft'].hidden = !valid || confirmed || rejected || editing || staleLink;
    ui['read-draft'].disabled = activity.busy;
    ui['draft-policy-title'].textContent = draft?.title ?? '';
    ui['policy-status'].textContent = confirmed ? '승인된 정책' : rejected ? '거절됨' : valid ? '승인 대기 · ' + draft.digest.slice(0, 12) : '화면 버전 변경';
    ui['policy-status'].toggleAttribute('data-approved', confirmed);
    ui.previous.hidden = !record.previous;
    setInlinePolicy('previous-source', record.previous);
    ui['review-note'].textContent = draft && !valid ? '화면 버전이 변경됐습니다. 현재 정책을 다시 검토해 주세요.' : '';
    ui['policy-link-change'].hidden = !staleLink;
    ui['current-version-link'].hidden = !staleLink || !valid;
    if (staleLink && valid) {
      ui['current-version-link'].href = workflowCommands.workflowDraftLink(id);
      ui['current-version-link'].textContent = '현재 버전 검토 · ' + draft.digest.slice(0, 12);
    }
    const historyLink = ui['review-history'];
    historyLink.hidden = !(record.approved || record.active?.approved || record.approvalHistory?.length);
    historyLink.href = '/p/' + (projectPath.split('/')[2] || 'unad-agent') + '/settings#project-approvals';
    ui['policy-records'].hidden = historyLink.hidden && !confirmed && !record.previous;
  }

  return {
    changedReviewLink,
    inspectionFor,
    mount,
    openLinkedReview,
    openPolicyDocument,
    setInlinePolicy,
    renderReviewStatus,
  };
}
