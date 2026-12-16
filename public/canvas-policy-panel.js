import { canvasHistory } from './canvas-context.js';
import { mountPolicyDraftEditor } from './canvas-react/canvas.js';
import {
  boardAction,
  conversationActive,
  dialogueTarget,
  formatReviewTime,
  notice,
  pageParams,
  policyTarget,
  projectUrl,
  request,
  ui,
  work,
} from './canvas-context.js';
import {
  activity,
  conversationState,
  editState,
  navigationState,
  policyState,
  workspaceState,
} from './canvas-state.js';

export function createPolicy({
  areaCommands,
  composerCommands,
  conversationsCommands,
  creationCommands,
  navigationCommands,
  previewCommands,
  reviewCommands,
  shellCommands,
  workflowCommands,
}) {
  // React owns the draft form; it is mounted synchronously so early renders and programmatic fill/focus work.
  const policyEditor = mountPolicyDraftEditor({
    slot: ui['policy-editor-slot'],
    onSubmit: form => submitPolicyEditor(form),
    onCancel: () => cancelPolicyEditor(),
  });

  function framePolicies(id) {
    return [...(navigationState.frames.get(id)?.policies ?? []), ...(work(id).links ?? [])];
  }

  function currentDraft(id = policyTarget()) {
    const draft = work(id).draft;
    if (!workspaceState.project || !draft || workspaceState.state.deletedScreens?.[id] || (draft.manifest.frameId ?? 'layout') !== id) return false;
    const frame = navigationState.frames.get(id);
    if (draft.manifest.interaction === 'document-review') {
      return Boolean(frame && draft.manifest.artifact === (workspaceState.state.workflowScreenArtifacts?.[id] || frame.artifact || workspaceState.project.artifact) &&
        draft.manifest.commit === (frame.commit || workspaceState.project.commit));
    }
    return workspaceState.project.artifact === draft.manifest.artifact && (!draft.manifest.commit || draft.manifest.commit === workspaceState.project.commit);
  }

  function approved(id = policyTarget()) {
    const record = work(id);
    return currentDraft(id) && record.approved?.digest === record.draft.digest;
  }

  function declined(id = policyTarget()) {
    const record = work(id);
    return currentDraft(id) && Boolean(record.declinedDrafts?.[record.draft.digest]);
  }

  function viewableDraftSource(id = policyTarget()) {
    return reviewCommands.inspectionFor(id)?.source ?? (approved(id) || declined(id) || !currentDraft(id) ? work(id).draft?.source : undefined);
  }

  function syncPolicyDraft() {
    const id = policyTarget();
    const { draft } = work(id);
    const source = viewableDraftSource(id);
    const shownAsApproved = approved(id) && policyState.policyId === 'workspace:approved';
    ui['draft-content'].hidden = !draft || policyState.editingFrame === id || shownAsApproved;
    ui['open-draft-policy-document'].hidden = !source || shownAsApproved || !(approved(id) || declined(id) || !currentDraft(id));
  }

  function activePolicy(id) {
    const record = work(id);
    const accepted = approved(id) ? record.draft : record.active?.draft;
    if (accepted) return { id: 'workspace:approved', title: accepted.title, markdown: accepted.source, scenarios: [] };
  }

  function policySummary(policy) {
    return policy?.markdown.split(/\r?\n/).find(line => line.trim() && !/^[#`@-]/.test(line)) || '';
  }

  function readingPolicy() {
    const id = policyTarget();
    return policyState.policyId === 'workspace:approved' ? activePolicy(id) : framePolicies(id).find(policy => policy.id === policyState.policyId);
  }

  function setPolicy(id) {
    policyState.policyId = id;
    const policy = readingPolicy();
    const approvedPolicy = id === 'workspace:approved';
    const record = work();
    ui['policy-read'].hidden = !policy;
    ui['policy-doc-status'].textContent = approvedPolicy ? '승인된 정책' : '연결된 정책';
    ui['policy-doc-status'].toggleAttribute('data-approved', approvedPolicy);
    ui['policy-doc-title'].textContent = policy?.title || '';
    ui['policy-doc-source'].hidden = !policy?.source;
    ui['policy-doc-source'].textContent = policy?.source ?? '';
    const decision = approvedPolicy && (approved() ? record.approved : record.active?.approved);
    ui['policy-approval-info'].hidden = !decision;
    ui['policy-approved-version'].textContent = decision?.digest ?? '';
    ui['policy-approved-at'].dateTime = decision?.at ?? '';
    ui['policy-approved-at'].textContent = decision ? formatReviewTime(decision.at) : '';
    ui['revise-policy'].disabled = !policy || activity.busy;
    const scenarios = policy?.scenarios ?? [];
    const scenarioTitles = Array.from((policy?.markdown ?? '').matchAll(/^[ \t]*(?:시나리오(?: 개요)?|예|Scenario(?: Outline| Template)?|Example):[ \t]*(.+)$/gm), match => match[1].trim());
    const [firstTitle] = scenarioTitles;
    const summary = ui['policy-scenario-summary'];
    summary.hidden = !firstTitle || Boolean(scenarios.length);
    summary.textContent = firstTitle ? '시나리오 · ' + firstTitle + (scenarioTitles.length > 1 ? ' 외 ' + (scenarioTitles.length - 1) + '개' : '') : '';
    ui['policy-scenarios'].hidden = !scenarios.length;
    ui['policy-scenarios'].replaceChildren(...scenarios.map(scenario => {
      const action = document.createElement('button');
      action.type = 'button';
      action.className = 'secondary';
      action.textContent = '실행 · ' + scenario.title;
      action.addEventListener('click', () => {
        navigationCommands.openTab('prototype');
        ui.scenario.value = scenario.id;
        previewCommands.renderPrototype();
        previewCommands.runExample(scenario.id);
      });
      return action;
    }));
    for (const choice of ui['linked-policies'].querySelectorAll('button')) {
      choice.setAttribute('aria-pressed', String(choice.dataset.policyId === id));
    }
    syncPolicyDraft();
  }

  function renderCandidates() {
    const targetId = policyTarget();
    const attached = new Set(framePolicies(targetId).map(policy => policy.id));
    const related = new Set([targetId, ...conversationsCommands.chatReferences(targetId)].flatMap(id => navigationState.frames.get(id)?.policyIds ?? []));
    const surface = navigationState.frames.get(targetId)?.surface;
    const matchingSurface = new Set([...navigationState.frames.values()].filter(frame => frame.surface === surface).flatMap(frame => frame.policyIds));
    const recommended = conversationsCommands.chatWork(policyTarget()).history.at(-1)?.recommendedPolicyId;
    const search = ui['policy-search'].value.trim().normalize('NFC').toLowerCase();
    const score = policy => (policy.id === recommended ? 4 : related.has(policy.id) ? 3 : matchingSurface.has(policy.id) ? 2 : 0);
    const results = [...workspaceState.policies.values()].filter(policy => !attached.has(policy.id) && (search ?
      (policy.title + ' ' + policy.markdown).normalize('NFC').toLowerCase().includes(search) : score(policy) > 0))
      .sort((left, right) => score(right) - score(left)).slice(0, search ? 20 : 4);
    ui['policy-matches'].replaceChildren(...results.map(policy => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = policy.title;
      button.setAttribute('aria-pressed', String(policy.id === policyState.candidateId));
      button.addEventListener('click', () => {
        if (policyState.candidateId !== policy.id) ui['candidate-raw'].open = false;
        policyState.candidateId = policy.id;
        renderCandidates();
      });
      return button;
    }));
    const policy = workspaceState.policies.get(policyState.candidateId);
    ui['policy-no-matches'].hidden = Boolean(results.length || policy);
    ui['candidate-detail'].hidden = !policy || attached.has(policyState.candidateId);
    ui['candidate-title'].textContent = policy?.title ?? '';
    ui['candidate-intro'].textContent = policySummary(policy);
    reviewCommands.setInlinePolicy('candidate-source', policy?.markdown);
    ui['link-existing'].disabled = activity.busy || !policy || !targetId;
  }

  function fillPolicyEditor(input) {
    policyEditor.fill(input);
  }

  function renderProposals(id) {
    const items = workspaceState.proposals.filter(item => item.frameId === id);
    ui.proposals.hidden = !items.length;
    const savedDraft = Boolean(work(id).draft);
    ui['proposal-count'].textContent = items.length.toLocaleString('ko-KR') + '개';
    ui['proposal-guidance'].textContent = savedDraft ? '저장된 정책이 있어 검토 초안은 읽기 전용입니다.' :
      '초안을 편집기로 가져와 검토할 수 있습니다.';
    const list = ui['proposal-list'];
    const expanded = new Set(Array.from(list.querySelectorAll('details[open]'), details => details.dataset.proposalId));
    const focused = list.contains(document.activeElement) ? document.activeElement.closest('details')?.dataset.proposalId : undefined;
    let focusTarget;
    list.replaceChildren(...items.map(item => {
      const row = document.createElement('li');
      const details = document.createElement('details');
      details.dataset.proposalId = item.id;
      details.open = expanded.has(item.id);
      const title = document.createElement('summary');
      title.textContent = item.input.scenario;
      const content = document.createElement('div');
      content.className = 'proposal-content';
      const steps = document.createElement('dl');
      steps.className = 'proposal-steps';
      for (const [key, label] of [['given', '조건'], ['when', '만일'], ['then', '그러면']]) {
        const step = document.createElement('div');
        const term = document.createElement('dt');
        const description = document.createElement('dd');
        term.textContent = label;
        description.textContent = item.input[key];
        step.append(term, description);
        steps.append(step);
      }
      const evidence = document.createElement('p');
      evidence.className = 'screen-notes proposal-evidence';
      const revision = ['화면 버전 ' + item.source.commit.slice(0, 8)];
      if (item.source.captureSha256) revision.push('캡처 번호 ' + item.source.captureSha256.slice(0, 8));
      if (item.evidence.length) revision.push('근거 ' + item.evidence.map(entry => entry.path).join(', '));
      evidence.textContent = revision.join(' · ');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'secondary';
      button.textContent = '편집기로 가져오기';
      button.hidden = savedDraft;
      button.disabled = activity.busy || policyState.editingFrame === id;
      button.addEventListener('click', () => {
        if (activity.busy || work(id).draft || policyState.editingFrame === id) return;
        fillPolicyEditor(item.input);
        policyState.newPolicyFrame = undefined;
        policyState.editingFrame = id;
        navigationCommands.openTab('policy');
        policyEditor.focus('scenario');
      });
      if (item.id === focused) focusTarget = title;
      content.append(steps, evidence, button);
      details.append(title, content);
      row.append(details);
      return row;
    }));
    focusTarget?.focus({ preventScroll: true });
  }

  function renderPolicy() {
    const id = navigationState.selected;
    const origin = work(id).sourcePolicy;
    ui['origin-policy-card'].hidden = !origin;
    ui['origin-policy-version'].textContent = origin ? origin.title + ' · ' + origin.digest.slice(0, 12) : '';
    const entry = workflowCommands.workflowForScreen(id);
    ui['workflow-policy-chat'].hidden = !entry;
    if (entry) ui['workflow-policy-chat'].href = workflowCommands.workflowConversationLink(entry);
    const request = policyState.policyRequest?.frameId === id ? policyState.policyRequest : undefined;
    ui['policy-request-context'].hidden = !request;
    ui['policy-request-area'].textContent = request?.area?.label ? '선택 영역 · ' + request.area.label : '';
    ui['policy-request-area'].hidden = !request?.area?.label;
    ui['policy-request-text'].textContent = request?.text ?? '';
    renderProposals(id);
    const links = framePolicies(id);
    const accepted = activePolicy(id);
    if (accepted) links.push(accepted);
    ui['linked-policies'].hidden = links.length < 2;
    ui['linked-policies'].replaceChildren(...links.map(rule => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = rule.title;
      button.dataset.policyId = rule.id;
      button.addEventListener('click', () => setPolicy(rule.id));
      return button;
    }));
    setPolicy(links.find(rule => rule.id === policyState.policyId)?.id ?? accepted?.id ?? links[0]?.id);
    if (ui['policy-discovery'].open) renderCandidates();
  }

  function openEditor() {
    const frame = navigationState.frames.get(policyTarget());
    if (!frame) return;
    if (policyState.editingFrame !== frame.id) {
      const input = work().draft?.input ?? { title: frame.title };
      fillPolicyEditor(input);
      policyState.newPolicyFrame = undefined;
      policyState.editingFrame = frame.id;
    }
    navigationCommands.openTab('policy');
    shellCommands.renderWork();
    policyEditor.focus('scenario');
  }

  function openPolicyAction() {
    if (!navigationState.selected) return;
    navigationCommands.openTab('policy');
    ui['tab-policy'].focus({ preventScroll: true });
  }

  function openRequestedPolicy(request) {
    const { frameId } = request;
    if (!navigationState.frames.has(frameId)) return;
    if (editState.screenEditing) areaCommands.exitScreenEdit(true, false);
    policyState.policyRequest = request;
    if (navigationState.selected !== frameId) {
      navigationCommands.select(frameId);
      boardAction('workspace:show-screen', { id: frameId });
    }
    const url = canvasHistory.currentUrl();
    url.searchParams.set('screen', frameId);
    url.searchParams.set('panel', 'policy');
    url.searchParams.set('policy-request', request.id);
    url.searchParams.delete('conversation');
    url.searchParams.delete('draft');
    canvasHistory.replaceClean(url);
    navigationCommands.openTab('policy');
    ui['policy-request-context'].scrollIntoView({ block: 'nearest' });
    ui['policy-request-context'].focus({ preventScroll: true });
  }

  function restorePolicyRequest(frameId) {
    const id = pageParams.get('policy-request');
    if (!id) return;
    const record = work(frameId);
    const request = [record.screenEdit, ...(record.screenEditArchive ?? [])].flatMap(edit => edit?.history ?? [])
      .map(message => message.policyRequest).find(request => request?.id === id && (!request.frameId || request.frameId === frameId));
    policyState.policyRequest = request && { ...request, frameId };
  }

  function policyInput(form) {
    return Object.fromEntries(Array.from(new FormData(form), ([name, value]) => [name, creationCommands.singleLine(value)]));
  }

  function mount() {
    ui['open-policy'].addEventListener('click', openPolicyAction);

    ui['edit-policy-draft'].addEventListener('click', openEditor);

    ui['write-manually'].addEventListener('click', openEditor);

    ui['policy-discovery'].addEventListener('toggle', () => {
      if (ui['policy-discovery'].open) renderCandidates();
    });

    ui['policy-search'].addEventListener('input', () => {
      policyState.candidateId = undefined;
      renderCandidates();
    });

    ui['ai-view-candidate'].addEventListener('click', () => {
      const frameId = dialogueTarget();
      const id = conversationsCommands.chatWork(frameId).history.at(-1)?.recommendedPolicyId;
      if (!workspaceState.policies.has(id)) return;
      if (navigationState.selected !== frameId) {
        navigationCommands.select(frameId);
        boardAction('workspace:show-screen', { id: frameId });
      }
      if (framePolicies(frameId).some(policy => policy.id === id)) {
        navigationCommands.openTab('policy');
        setPolicy(id);
        ui['policy-read'].scrollIntoView({ block: 'nearest' });
        return;
      }
      policyState.candidateId = id;
      ui['policy-discovery'].open = true;
      ui['candidate-raw'].open = false;
      navigationCommands.openTab('policy');
      ui['candidate-detail'].scrollIntoView({ block: 'nearest' });
    });

    ui['link-existing'].addEventListener('click', () => {
      const frameId = policyTarget();
      const policy = workspaceState.policies.get(policyState.candidateId);
      if (!frameId || !policy) return;
      void shellCommands.perform('기존 정책을 연결하고 있습니다.', async () => {
        workspaceState.state = await request('/api/link-policy', { frameId, policyId: policy.id, digest: policy.digest });
        policyState.candidateId = undefined;
        setPolicy(policy.id);
        notice('이 화면에 기존 정책을 연결했습니다.');
      });
    });

    ui['revise-policy'].addEventListener('click', () => {
      const id = policyTarget();
      const base = framePolicies(id).find(policy => policy.id === policyState.policyId) ??
        (policyState.policyId === 'workspace:approved' ? activePolicy(id) : undefined);
      if (!base) return;
      policyState.revisionBases.set(conversationsCommands.conversationKey(id, false), base);
      navigationState.target = id;
      policyState.reviewFrame = undefined;
      navigationCommands.openTab('ai');
      conversationState.messageGuide = '이 정책에서 바꿀 조건이나 기대 결과를 알려 주세요.';
      composerCommands.renderComposer();
      ui.message.focus({ preventScroll: true });
    });

    ui['clear-base'].addEventListener('click', () => {
      policyState.revisionBases.set(conversationsCommands.conversationKey(dialogueTarget(), false), null);
      composerCommands.renderComposer();
    });

    ui['write-with-ai'].addEventListener('click', () => {
      const frameId = navigationState.selected;
      if (frameId) startPolicyAuthoring({ frameId, generate: false });
    });
  }

  function cancelPolicyEditor() {
    policyState.editingFrame = undefined;
    policyState.newPolicyFrame = undefined;
    shellCommands.renderWork();
  }

  function submitPolicyEditor(form) {
    const frameId = policyTarget();
    if (policyState.editingFrame !== frameId) return;
    const createOnly = policyState.newPolicyFrame === frameId;
    const input = policyInput(form);
    void shellCommands.perform('정책 초안을 저장하고 있습니다.', async () => {
      workspaceState.state = await request('/api/draft', { frameId, input, ...(createOnly && { createOnly }) });
      if (policyState.editingFrame === frameId) policyState.editingFrame = policyState.newPolicyFrame = undefined;
      if (createOnly && work(frameId).draft?.digest) {
        location.assign(projectUrl('/?' + new URLSearchParams({ screen: frameId, panel: 'policy', draft: work(frameId).draft.digest })));
        return;
      }
      notice('이 화면의 정책 초안을 저장했습니다.');
    });
  }

  function savedAuthoringDraft(frameId) {
    return Boolean(frameId && work(frameId).draft && !approved(frameId));
  }

  function startPolicyAuthoring({ frameId, designRevision, policyRequestId, generate = false, revise = false }) {
    if (!frameId || activity.busy) return;
    const sourceRequest = policyState.policyRequest?.frameId === frameId ? policyState.policyRequest : undefined;
    const record = work(frameId);
    const expectedDraft = revise ? record.draft?.digest : undefined;
    const requestedEdit = sourceRequest && [record.screenEdit, ...(record.screenEditArchive ?? [])]
      .find(edit => edit?.history.some(message => message.policyRequest?.id === sourceRequest.id));
    if (!designRevision && requestedEdit) policyRequestId = sourceRequest.id;
    const fromDesign = Boolean(designRevision || policyRequestId);
    const current = conversationsCommands.currentConversation(frameId);
    const plain = current && !current.policyAuthoring && current.history.length &&
      !current.workflowPolicy && !current.screenProposal && !current.screenReceipt && !current.canvasFileId &&
      !current.prototypeProposal && !current.prototypeReceipt ? current : undefined;
    const generalAuthoring = !fromDesign && Object.values(workspaceState.state.conversations ?? {})
      .filter(entry => entry.frameId === frameId && entry.policyAuthoring && !entry.policyAuthoring.snapshotDigest)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    const existing = fromDesign ? (!generate && plain) : (plain ?? generalAuthoring);
    let opened = false;
    void shellCommands.perform('', async () => {
      const result = await request('/api/conversations', { frameId, policyAuthoring: true,
        ...(designRevision && { designRevision }), ...(policyRequestId && { policyRequestId }), ...(existing && { conversationId: existing.id }) });
      workspaceState.state = result.state;
      opened = conversationsCommands.activateConversation(result.conversationId, true);
    }).then(() => {
      if (!opened || activity.busy || dialogueTarget() !== frameId || !conversationActive()) return;
      if (work(frameId).draft && (!revise || work(frameId).draft.digest !== expectedDraft)) {
        reviewCommands.openSavedDraftReview(frameId);
        return;
      }
      navigationState.target = frameId;
      policyState.reviewFrame = undefined;
      const authoring = conversationsCommands.currentConversation(frameId)?.policyAuthoring;
      conversationState.dialogueArea = authoring?.selection && { ...authoring.selection, frameId };
      navigationCommands.openTab('ai');
      if (sourceRequest && !generate && !work(frameId).draft && !ui.message.value.trim()) {
        ui.message.value = sourceRequest.text;
        ui.message.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (generate && !authoring?.pending) void composerCommands.proposeFromAuthoring(revise ? 'revise' : 'create');
      ui.message.focus({ preventScroll: true });
    });
  }

  return {
    activePolicy,
    savedAuthoringDraft,
    startPolicyAuthoring,
    approved,
    currentDraft,
    declined,
    fillPolicyEditor,
    focusPolicyEditor: name => policyEditor.focus(name),
    policyEditor,
    framePolicies,
    mount,
    openEditor,
    openPolicyAction,
    openRequestedPolicy,
    policyInput,
    readingPolicy,
    renderPolicy,
    restorePolicyRequest,
    setPolicy,
    syncPolicyDraft,
    viewableDraftSource,
  };
}
