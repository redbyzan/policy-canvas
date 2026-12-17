import type { WorkspaceShellView } from '@policy-canvas/contracts/canvas';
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
  type CanvasPolicy,
} from './canvas-state.js';

import type { PolicyFieldName, PolicyInput } from '../../../../lib/canvas-policy-authoring.mjs';
import type { Message } from '../../../../lib/policy.mjs';
import type { Conversation, Workspace } from '../workspace.js';
import type { createComposer } from './canvas-composer.js';
import type { createConversations } from './canvas-conversation-flow.js';
import type { createNavigation } from './canvas-navigation.js';
import type { createPreview } from './canvas-preview.js';
import type { createReview } from './canvas-policy-review.js';

type PolicyRequest = NonNullable<Message['policyRequest']>;
type PolicyOptions = {
  areaCommands: { exitScreenEdit: (closeFrame: boolean, redraw?: boolean) => void };
  composerCommands: Pick<ReturnType<typeof createComposer>, 'renderComposer' | 'proposeFromAuthoring'>;
  conversationsCommands: Pick<ReturnType<typeof createConversations>,
    'chatReferences' | 'chatWork' | 'conversationKey' | 'currentConversation' | 'activateConversation'>;
  creationCommands: { singleLine: (value: string) => string };
  navigationCommands: Pick<ReturnType<typeof createNavigation>, 'openTab' | 'select'>;
  previewCommands: Pick<ReturnType<typeof createPreview>, 'selectScenario' | 'runExample'>;
  reviewCommands: Pick<ReturnType<typeof createReview>, 'inspectionFor' | 'setInlinePolicy' | 'openSavedDraftReview'>;
  shellView: Pick<WorkspaceShellView, 'setDraftPresentation'>;
  shellCommands: { perform: (message: string, action: () => Promise<void>) => Promise<void>; renderWork: () => void };
  workflowCommands: {
    workflowForScreen: (id?: string) => Conversation | undefined;
    workflowConversationLink: (entry: Conversation) => string;
  };
};
type AuthoringOptions = {
  frameId?: string; designRevision?: string; policyRequestId?: string; generate?: boolean; revise?: boolean;
};

const el = (id: string) => ui[id]!;
const details = (id: string) => el(id) as HTMLDetailsElement;
const message = () => ui.message as HTMLTextAreaElement;
const frameFor = (id: string | undefined) => id === undefined ? undefined : navigationState.frames.get(id);
const candidatePolicy = () => policyState.candidateId === undefined ? undefined : workspaceState.policies.get(policyState.candidateId);

export function createPolicy({
  areaCommands,
  composerCommands,
  conversationsCommands,
  creationCommands,
  navigationCommands,
  previewCommands,
  reviewCommands,
  shellView,
  shellCommands,
  workflowCommands,
}: PolicyOptions) {
  // React owns the draft form; it is mounted synchronously so early renders and programmatic fill/focus work.
  const policyEditor = mountPolicyDraftEditor({
    slot: el('policy-editor-slot'),
    onSubmit: form => submitPolicyEditor(form),
    onCancel: () => cancelPolicyEditor(),
  });

  function framePolicies(id: string | undefined): CanvasPolicy[] {
    return [...(frameFor(id)?.policies ?? []), ...((work(id).links ?? []) as CanvasPolicy[])];
  }

  function currentDraft(id: string | undefined = policyTarget()): boolean {
    const draft = work(id).draft;
    const { workflowScreenArtifacts } = workspaceState.state;
    if (id === undefined || !workspaceState.project || !draft || workspaceState.state.deletedScreens?.[id] || (draft.manifest.frameId ?? 'layout') !== id) return false;
    const frame = navigationState.frames.get(id);
    if (draft.manifest.interaction === 'document-review') {
      return Boolean(frame && draft.manifest.artifact === (workflowScreenArtifacts?.[id] || frame.artifact || workspaceState.project.artifact) &&
        draft.manifest.commit === (frame.commit || workspaceState.project.commit));
    }
    return workspaceState.project.artifact === draft.manifest.artifact && (!draft.manifest.commit || draft.manifest.commit === workspaceState.project.commit);
  }

  function approved(id: string | undefined = policyTarget()): boolean {
    const record = work(id);
    return currentDraft(id) && record.approved?.digest === record.draft?.digest;
  }

  function declined(id: string | undefined = policyTarget()): boolean {
    const record = work(id);
    const digest = record.draft?.digest;
    return currentDraft(id) && digest !== undefined && Boolean(record.declinedDrafts?.[digest]);
  }

  function viewableDraftSource(id: string | undefined = policyTarget()): string | undefined {
    return reviewCommands.inspectionFor(id)?.source ?? (approved(id) || declined(id) || !currentDraft(id) ? work(id).draft?.source : undefined);
  }

  function syncPolicyDraft() {
    const id = policyTarget();
    const { draft } = work(id);
    const source = viewableDraftSource(id);
    const shownAsApproved = approved(id) && policyState.policyId === 'workspace:approved';
    shellView.setDraftPresentation({
      cardHidden: !draft || policyState.editingFrame === id || shownAsApproved,
      documentHidden: !source || shownAsApproved || !(approved(id) || declined(id) || !currentDraft(id)),
    });
  }

  function activePolicy(id: string | undefined): CanvasPolicy | undefined {
    const record = work(id);
    const accepted = approved(id) ? record.draft : record.active?.draft;
    if (accepted) return { id: 'workspace:approved', title: accepted.title, markdown: accepted.source, scenarios: [] };
  }

  function policySummary(policy?: CanvasPolicy) {
    return policy?.markdown.split(/\r?\n/).find(line => line.trim() && !/^[#`@-]/.test(line)) || '';
  }

  function readingPolicy(): CanvasPolicy | undefined {
    const id = policyTarget();
    return policyState.policyId === 'workspace:approved' ? activePolicy(id) : framePolicies(id).find(policy => policy.id === policyState.policyId);
  }

  function setPolicy(id: string | undefined) {
    policyState.policyId = id;
    const policy = readingPolicy();
    const approvedPolicy = id === 'workspace:approved';
    const record = work();
    el('policy-read').hidden = !policy;
    el('policy-doc-status').textContent = approvedPolicy ? '승인된 정책' : '연결된 정책';
    el('policy-doc-status').toggleAttribute('data-approved', approvedPolicy);
    el('policy-doc-title').textContent = policy?.title || '';
    el('policy-doc-source').hidden = !policy?.source;
    el('policy-doc-source').textContent = policy?.source ?? '';
    const decision = approvedPolicy && (approved() ? record.approved : record.active?.approved);
    el('policy-approval-info').hidden = !decision;
    el('policy-approved-version').textContent = decision ? decision.digest : '';
    (el('policy-approved-at') as HTMLTimeElement).dateTime = decision ? decision.at : '';
    el('policy-approved-at').textContent = decision ? formatReviewTime(decision.at) : '';
    el('revise-policy').disabled = !policy || activity.busy;
    const scenarios = policy?.scenarios ?? [];
    const scenarioTitles = Array.from((policy?.markdown ?? '').matchAll(/^[ \t]*(?:시나리오(?: 개요)?|예|Scenario(?: Outline| Template)?|Example):[ \t]*(.+)$/gm), match => match[1]!.trim());
    const [firstTitle] = scenarioTitles;
    const summary = el('policy-scenario-summary');
    summary.hidden = !firstTitle || Boolean(scenarios.length);
    summary.textContent = firstTitle ? '시나리오 · ' + firstTitle + (scenarioTitles.length > 1 ? ' 외 ' + (scenarioTitles.length - 1) + '개' : '') : '';
    el('policy-scenarios').hidden = !scenarios.length;
    el('policy-scenarios').replaceChildren(...scenarios.map(scenario => {
      const action = document.createElement('button');
      action.type = 'button';
      action.className = 'secondary';
      action.textContent = '실행 · ' + scenario.title;
      action.addEventListener('click', () => {
        navigationCommands.openTab('prototype');
        previewCommands.selectScenario(scenario.id);
        previewCommands.runExample(scenario.id);
      });
      return action;
    }));
    for (const choice of el('linked-policies').querySelectorAll('button')) {
      choice.setAttribute('aria-pressed', String(choice.dataset.policyId === id));
    }
    syncPolicyDraft();
  }

  function renderCandidates() {
    const targetId = policyTarget();
    const attached = new Set(framePolicies(targetId).map(policy => policy.id));
    const related = new Set([targetId, ...conversationsCommands.chatReferences(targetId)].flatMap(id => frameFor(id)?.policyIds ?? []));
    const surface = frameFor(targetId)?.surface;
    const matchingSurface = new Set([...navigationState.frames.values()].filter(frame => frame.surface === surface).flatMap(frame => frame.policyIds));
    const recommended = conversationsCommands.chatWork(policyTarget()).history.at(-1)?.recommendedPolicyId;
    const search = (el('policy-search') as HTMLInputElement).value.trim().normalize('NFC').toLowerCase();
    const score = (policy: CanvasPolicy) => (policy.id === recommended ? 4 : related.has(policy.id) ? 3 : matchingSurface.has(policy.id) ? 2 : 0);
    const results = [...workspaceState.policies.values()].filter(policy => !attached.has(policy.id) && (search ?
      (policy.title + ' ' + policy.markdown).normalize('NFC').toLowerCase().includes(search) : score(policy) > 0))
      .sort((left, right) => score(right) - score(left)).slice(0, search ? 20 : 4);
    el('policy-matches').replaceChildren(...results.map(policy => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = policy.title;
      button.setAttribute('aria-pressed', String(policy.id === policyState.candidateId));
      button.addEventListener('click', () => {
        if (policyState.candidateId !== policy.id) details('candidate-raw').open = false;
        policyState.candidateId = policy.id;
        renderCandidates();
      });
      return button;
    }));
    const policy = candidatePolicy();
    el('policy-no-matches').hidden = Boolean(results.length || policy);
    el('candidate-detail').hidden = !policy || attached.has(policyState.candidateId!);
    el('candidate-title').textContent = policy?.title ?? '';
    el('candidate-intro').textContent = policySummary(policy);
    reviewCommands.setInlinePolicy('candidate-source', policy?.markdown);
    el('link-existing').disabled = activity.busy || !policy || !targetId;
  }

  function fillPolicyEditor(input?: PolicyInput) {
    policyEditor.fill(input);
  }

  function renderProposals(id: string | undefined) {
    const items = workspaceState.proposals.filter(item => item.frameId === id);
    el('proposals').hidden = !items.length;
    const savedDraft = Boolean(work(id).draft);
    el('proposal-count').textContent = items.length.toLocaleString('ko-KR') + '개';
    el('proposal-guidance').textContent = savedDraft ? '저장된 정책이 있어 검토 초안은 읽기 전용입니다.' :
      '초안을 편집기로 가져와 검토할 수 있습니다.';
    const list = el('proposal-list');
    const expanded = new Set(Array.from(list.querySelectorAll<HTMLDetailsElement>('details[open]'), entry => entry.dataset.proposalId));
    const active = document.activeElement;
    const focused = active && list.contains(active) ? active.closest('details')?.dataset.proposalId : undefined;
    let focusTarget: HTMLElement | undefined;
    list.replaceChildren(...items.map(item => {
      const row = document.createElement('li');
      const section = document.createElement('details');
      section.dataset.proposalId = item.id;
      section.open = expanded.has(item.id);
      const title = document.createElement('summary');
      title.textContent = item.input.scenario;
      const content = document.createElement('div');
      content.className = 'proposal-content';
      const steps = document.createElement('dl');
      steps.className = 'proposal-steps';
      for (const [key, label] of [['given', '조건'], ['when', '만일'], ['then', '그러면']] as const) {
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
      section.append(title, content);
      row.append(section);
      return row;
    }));
    focusTarget?.focus({ preventScroll: true });
  }

  function renderPolicy() {
    const id = navigationState.selected;
    const origin = work(id).sourcePolicy;
    el('origin-policy-card').hidden = !origin;
    el('origin-policy-version').textContent = origin ? origin.title + ' · ' + origin.digest.slice(0, 12) : '';
    const entry = workflowCommands.workflowForScreen(id);
    el('workflow-policy-chat').hidden = !entry;
    if (entry) (el('workflow-policy-chat') as HTMLAnchorElement).href = workflowCommands.workflowConversationLink(entry);
    const pending = policyState.policyRequest?.frameId === id ? policyState.policyRequest : undefined;
    el('policy-request-context').hidden = !pending;
    el('policy-request-area').textContent = pending?.area?.label ? '선택 영역 · ' + pending.area.label : '';
    el('policy-request-area').hidden = !pending?.area?.label;
    el('policy-request-text').textContent = pending?.text ?? '';
    renderProposals(id);
    const links = framePolicies(id);
    const accepted = activePolicy(id);
    if (accepted) links.push(accepted);
    el('linked-policies').hidden = links.length < 2;
    el('linked-policies').replaceChildren(...links.map(rule => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = rule.title;
      button.dataset.policyId = rule.id;
      button.addEventListener('click', () => setPolicy(rule.id));
      return button;
    }));
    setPolicy(links.find(rule => rule.id === policyState.policyId)?.id ?? accepted?.id ?? links[0]?.id);
    if (details('policy-discovery').open) renderCandidates();
  }

  function openEditor() {
    const frame = frameFor(policyTarget());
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
    el('tab-policy').focus({ preventScroll: true });
  }

  function openRequestedPolicy(request: PolicyRequest) {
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
    el('policy-request-context').scrollIntoView({ block: 'nearest' });
    el('policy-request-context').focus({ preventScroll: true });
  }

  function restorePolicyRequest(frameId: string | undefined) {
    const id = pageParams.get('policy-request');
    if (!id) return;
    const record = work(frameId);
    const found = [record.screenEdit, ...(record.screenEditArchive ?? [])].flatMap(edit => edit?.history ?? [])
      .map(entry => entry.policyRequest).find(candidate => candidate?.id === id && (!candidate.frameId || candidate.frameId === frameId));
    policyState.policyRequest = found && { ...found, frameId };
  }

  function policyInput(form: HTMLFormElement): Record<string, string> {
    return Object.fromEntries(Array.from(new FormData(form), ([name, value]) => [name, creationCommands.singleLine(typeof value === 'string' ? value : '')]));
  }

  function mount() {

    el('edit-policy-draft').addEventListener('click', openEditor);

    el('write-manually').addEventListener('click', openEditor);

    el('policy-discovery').addEventListener('toggle', () => {
      if (details('policy-discovery').open) renderCandidates();
    });

    el('policy-search').addEventListener('input', () => {
      policyState.candidateId = undefined;
      renderCandidates();
    });

    el('ai-view-candidate').addEventListener('click', () => {
      const frameId = dialogueTarget();
      const id = conversationsCommands.chatWork(frameId).history.at(-1)?.recommendedPolicyId;
      if (!id || !workspaceState.policies.has(id)) return;
      if (navigationState.selected !== frameId) {
        navigationCommands.select(frameId);
        boardAction('workspace:show-screen', { id: frameId });
      }
      if (framePolicies(frameId).some(policy => policy.id === id)) {
        navigationCommands.openTab('policy');
        setPolicy(id);
        el('policy-read').scrollIntoView({ block: 'nearest' });
        return;
      }
      policyState.candidateId = id;
      details('policy-discovery').open = true;
      details('candidate-raw').open = false;
      navigationCommands.openTab('policy');
      el('candidate-detail').scrollIntoView({ block: 'nearest' });
    });

    el('link-existing').addEventListener('click', () => {
      const frameId = policyTarget();
      const policy = candidatePolicy();
      if (!frameId || !policy) return;
      void shellCommands.perform('기존 정책을 연결하고 있습니다.', async () => {
        workspaceState.state = await request<Workspace>('/api/link-policy', { frameId, policyId: policy.id, digest: policy.digest });
        policyState.candidateId = undefined;
        setPolicy(policy.id);
        notice('이 화면에 기존 정책을 연결했습니다.');
      });
    });

    el('revise-policy').addEventListener('click', () => {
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
      message().focus({ preventScroll: true });
    });

    el('clear-base').addEventListener('click', () => {
      policyState.revisionBases.set(conversationsCommands.conversationKey(dialogueTarget(), false), null);
      composerCommands.renderComposer();
    });

    el('write-with-ai').addEventListener('click', () => {
      const frameId = navigationState.selected;
      if (frameId) startPolicyAuthoring({ frameId, generate: false });
    });
  }

  function cancelPolicyEditor() {
    policyState.editingFrame = undefined;
    policyState.newPolicyFrame = undefined;
    shellCommands.renderWork();
  }

  function submitPolicyEditor(form: HTMLFormElement) {
    const frameId = policyTarget();
    if (policyState.editingFrame !== frameId) return;
    const createOnly = policyState.newPolicyFrame === frameId;
    const input = policyInput(form);
    void shellCommands.perform('정책 초안을 저장하고 있습니다.', async () => {
      workspaceState.state = await request<Workspace>('/api/draft', { frameId, input, ...(createOnly && { createOnly }) });
      if (policyState.editingFrame === frameId) policyState.editingFrame = policyState.newPolicyFrame = undefined;
      const digest = work(frameId).draft?.digest;
      if (createOnly && digest && frameId !== undefined) {
        location.assign(projectUrl('/?' + new URLSearchParams({ screen: frameId, panel: 'policy', draft: digest })));
        return;
      }
      notice('이 화면의 정책 초안을 저장했습니다.');
    });
  }

  function savedAuthoringDraft(frameId: string | undefined) {
    return Boolean(frameId && work(frameId).draft && !approved(frameId));
  }

  function startPolicyAuthoring({ frameId, designRevision, policyRequestId, generate = false, revise = false }: AuthoringOptions) {
    if (!frameId || activity.busy) return;
    const sourceRequest = policyState.policyRequest?.frameId === frameId ? policyState.policyRequest : undefined;
    const record = work(frameId);
    const expectedDraft = revise ? record.draft?.digest : undefined;
    const requestedEdit = sourceRequest && [record.screenEdit, ...(record.screenEditArchive ?? [])]
      .find(edit => edit?.history.some(entry => entry.policyRequest?.id === sourceRequest.id));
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
      const result = await request<{ state: Workspace; conversationId: string }>('/api/conversations', { frameId, policyAuthoring: true,
        ...(designRevision && { designRevision }), ...(policyRequestId && { policyRequestId }), ...(existing && { conversationId: existing.id }) });
      workspaceState.state = result.state;
      opened = Boolean(conversationsCommands.activateConversation(result.conversationId, true));
    }).then(() => {
      if (!opened || activity.busy || dialogueTarget() !== frameId || !conversationActive()) return;
      if (work(frameId).draft && (!revise || work(frameId).draft?.digest !== expectedDraft)) {
        reviewCommands.openSavedDraftReview(frameId);
        return;
      }
      navigationState.target = frameId;
      policyState.reviewFrame = undefined;
      const authoring = conversationsCommands.currentConversation(frameId)?.policyAuthoring;
      conversationState.dialogueArea = authoring?.selection && { ...authoring.selection, frameId };
      navigationCommands.openTab('ai');
      if (sourceRequest && !generate && !work(frameId).draft && !message().value.trim()) {
        message().value = sourceRequest.text;
        message().dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (generate && !authoring?.pending) void composerCommands.proposeFromAuthoring(revise ? 'revise' : 'create');
      message().focus({ preventScroll: true });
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
    focusPolicyEditor: (name: PolicyFieldName) => policyEditor.focus(name),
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
