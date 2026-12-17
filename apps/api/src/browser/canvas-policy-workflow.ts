import { mountWorkflowDialog, mountWorkflowHistory, mountWorkflowMachine, mountWorkflowPolicyEditor } from './canvas-react/canvas.js';
import { renderPolicyStory } from './policy-document.js';
import { prototypeObservationStatus, workflowPrototypeStatus, workflowVerification } from './canvas-conversations.js';
import { conversationActive, formatReviewTime, notice, projectUrl, request, ui, work } from './canvas-context.js';
import { activity, conversationState, editState, navigationState, policyState, workspaceState } from './canvas-state.js';
import { parseStateEvent, verificationCases, workflowStates } from './workflow-machine.mjs';

import type { MessagePayloadOnWire, WorkflowFrameMessage, WorkflowVerifyCommand } from '../../../../packages/contracts/dist/frame-messages.mjs';
import type { WorkflowEdgeDef } from '../../../../lib/canvas-workflow.mjs';
import type { WorkflowPrototypeView } from '../../../../lib/canvas-preview.mjs';
import type { Conversation, Workspace } from '../workspace.js';
import type { createComposer } from './canvas-composer.js';
import type { createConversations } from './canvas-conversation-flow.js';
import type { createReview } from './canvas-policy-review.js';

type PrototypeDetails = {
  id: string; artifact: string; draftDigest: string; live?: boolean;
  policy?: { source: string; bindings: Record<string, readonly string[]> };
};
/** Snapshot-only additions the server attaches to a conversation that has a prototype. */
type WorkflowEntry = Conversation & { prototypeDetails?: PrototypeDetails; prototypeProposalDetails?: PrototypeDetails };
// parseStateEvent validates `to` against the transition table but declares it as unknown.
type StateChange = Omit<NonNullable<ReturnType<typeof parseStateEvent>>, 'to'> & { to: string };
type PrototypeSession = {
  conversationId: string; prototypeId: string; preview: boolean; loaded: boolean; trigger: HTMLElement | null; selected: string;
  channel: string; actual: string; actualCase: string | undefined; last: StateChange | undefined; lastSeq: number; error?: string;
};
type PrepareAction = 'draft-story' | 'draft-policy' | 'prepare-screen' | 'prepare-prototype';
type WorkflowOptions = {
  composerCommands: Pick<ReturnType<typeof createComposer>, 'renderComposer'>;
  conversationsCommands: Pick<ReturnType<typeof createConversations>,
    'isProjectPolicyConversation' | 'conversationLocation' | 'captureChatScroll' | 'restoreChatScroll' | 'currentConversation' | 'renderHistory'>;
  policyCommands: { approved: (id?: string) => boolean };
  reviewCommands: Pick<ReturnType<typeof createReview>, 'openPolicyDocument'>;
  shellCommands: { perform: (message: string, action: () => Promise<void>) => Promise<void> };
};

const el = (id: string) => ui[id]!;
const message = () => ui.message as HTMLTextAreaElement;

export function createWorkflow({ composerCommands, conversationsCommands, policyCommands, reviewCommands, shellCommands }: WorkflowOptions) {
  const workflowPanels = new Map<string, boolean>();
  let workflowPolicyEditor: string | undefined;
  const policyEditor = mountWorkflowPolicyEditor({
    slot: el('workflow-policy-editor-slot'),
    onSubmit: source => submitWorkflowPolicy(source),
    onCancel: () => cancelWorkflowPolicy(),
  });
  const setWorkflowHistory = mountWorkflowHistory(el('workflow-review-history-slot'));
  let prototypeDialog: PrototypeSession | undefined;

  function conversationWorkflow(entry?: WorkflowEntry): entry is WorkflowEntry {
    return Boolean(entry && ((conversationsCommands.isProjectPolicyConversation(entry) && !entry.projectChat) ||
      entry.proposedStory || entry.workflowPolicy || workflowPanels.has(entry.id)));
  }

  function workflowConversationLink(entry: WorkflowEntry) {
    return conversationsCommands.conversationLocation(entry, conversationsCommands.isProjectPolicyConversation(entry) ? '/conversations' : '/');
  }

  function workflowForScreen(id?: string): WorkflowEntry | undefined {
    if (!id) return;
    return Object.values(workspaceState.state.conversations ?? {}).find(entry => entry.workflowPolicy && entry.screenReceipt?.id === id);
  }

  function workflowDraftLink(id: string) {
    const params = new URLSearchParams({ screen: id, panel: 'policy' });
    const draft = work(id).draft;
    if (draft?.digest) params.set('draft', draft.digest);
    return projectUrl('/?' + params);
  }

  function renderWorkflowReviewHistory(entry: WorkflowEntry) {
    const current = workflowVerification(entry);
    const previous = [...(entry.prototypeVerifications ?? [])].reverse().filter(report => report.at !== current?.at);
    el('workflow-review-history').hidden = previous.length === 0;
    setWorkflowHistory(previous.map((report, index) => ({
      key: [entry.id, report.prototypeId, report.at, previous.length - index].join(':'),
      summary: [prototypeObservationStatus(report), report.cases.filter(item => item.passed).length + '/' + report.cases.length + '개 사례',
        report.at && formatReviewTime(report.at)].filter(Boolean).join(' · '),
      version: '정책 ' + report.version.draftDigest.slice(0, 8) + ' · 실행 ' + report.version.artifact.slice(0, 8),
      cases: report.cases.map(item => ({ id: item.id, text: item.label + ' · ' + workflowCaseText(item.observed) })),
    })));
  }

  function usesStoryDiscussion(entry?: WorkflowEntry) {
    return conversationWorkflow(entry) && conversationsCommands.isProjectPolicyConversation(entry) &&
      !entry.canvasFileId && !entry.workflowPolicy && !entry.screenReceipt;
  }

  function renderConversationWorkflow(entry: WorkflowEntry | undefined, allowed: boolean) {
    const visible = allowed && conversationWorkflow(entry);
    const editing = visible && workflowPolicyEditor === entry.id;
    const expanded = visible && (editing || (workflowPanels.get(entry.id) ??
      (usesStoryDiscussion(entry) || !(message().value.trim() || entry.history.some(item => item.role === 'user')))));
    const panel = el('conversation-workflow');
    const details = el('workflow-details');
    const position = panel.hidden === visible || (visible && details.hidden === expanded) ? conversationsCommands.captureChatScroll() : undefined;
    el('workflow-toggle').hidden = !allowed || visible;
    el('workflow-toggle').setAttribute('aria-expanded', String(visible));
    panel.hidden = !visible;
    panel.toggleAttribute('data-compact', visible && !expanded);
    details.hidden = !expanded;
    const collapse = el('workflow-collapse');
    collapse.setAttribute('aria-expanded', String(expanded));
    collapse.textContent = expanded ? '접기' : '펼치기';
    collapse.disabled = editing;
    if (position) conversationsCommands.restoreChatScroll(position);
    if (!visible) return;
    renderWorkflowReviewHistory(entry);

    const { workflowPolicy: policy, screenReceipt, prototypeReceipt } = entry;
    const file = entry.canvasFileId === undefined ? undefined : workspaceState.state.canvasFiles?.[entry.canvasFileId];
    const fileScreen = Boolean(file && entry.canvasFilePurpose === 'screen');
    const canPrepareScreen = workspaceState.screenAuthoring || Boolean(file);
    const storyFirst = conversationsCommands.isProjectPolicyConversation(entry) && !entry.canvasFileId;
    panel.toggleAttribute('data-story-first', storyFirst);
    const proposal = entry.proposedStory?.historyLength === entry.history.length ? entry.proposedStory : undefined;
    const visibleStory = policy?.story ? policy : proposal;
    const composing = Boolean(message().value.trim());
    const screenProposal = entry.screenProposal?.policyDigest === policy?.digest ? entry.screenProposal : undefined;
    const prototypeProposal = entry.prototypeProposalCurrent !== false ? entry.prototypeProposal : undefined;
    const screenId = screenReceipt?.id;
    const policyApproved = Boolean(screenId && policyCommands.approved(screenId));
    const report = workflowVerification(entry);
    const prototypeReady = prototypeReceipt && entry.prototypeCurrent !== false;
    const needsPolicy = (!policy && (!fileScreen || screenId)) || (screenId && !policyApproved);
    const active = storyFirst && !policy ? 'story' : needsPolicy ? 'policy' : !screenId ? 'screen' : 'prototype';
    el('workflow-title').textContent = screenReceipt?.title ?? screenProposal?.spec.title ?? policy?.title ??
      (storyFirst ? '사용자 스토리로 정책 시작' : '정책·화면 제작');
    el('workflow-context').textContent = file ? '참고 파일 · ' + file.name :
      conversationsCommands.isProjectPolicyConversation(entry) ? (screenReceipt ? '등록한 화면 · ' + screenReceipt.title : '프로젝트 정책 · 화면 연결 전') :
      '작업 기준 화면 · ' + (navigationState.frames.get(entry.frameId)?.title ?? entry.frameTitle);
    el('workflow-story').hidden = !visibleStory;
    el('workflow-story-title').textContent = policy?.story ? '사용자 스토리' : '제안된 사용자 스토리';
    renderPolicyStory(el('workflow-story-facts'), visibleStory?.story);
    el('workflow-story-journey').replaceChildren(...(visibleStory?.journey ?? []).map(step => {
      const item = document.createElement('li');
      item.textContent = step;
      return item;
    }));
    el('workflow-story-step').hidden = !storyFirst;
    el('workflow-story-status').textContent = policy?.story ? '확인됨' : proposal ? '확인할 제안' : '협의 중';
    el('workflow-policy-status').textContent = policyApproved ? '승인됨' : screenId && policy ? '승인 대기' :
      policy ? '초안 작성됨' : '작성 전';
    el('workflow-screen-status').textContent = screenId ? '등록됨' : screenProposal ? '시안 준비됨' : '제작 전';
    el('workflow-prototype-status').textContent = workflowPrototypeStatus(entry);
    for (const stage of ['story', 'policy', 'screen', 'prototype']) {
      if (stage === active) el('workflow-' + stage + '-step').setAttribute('aria-current', 'step');
      else el('workflow-' + stage + '-step').removeAttribute('aria-current');
    }
    el('workflow-policy-actions').hidden = !policy || editing;
    el('edit-workflow-policy').disabled = activity.busy;
    policyEditor.setOpen(editing);
    policyEditor.setBusy(activity.busy);
    el('workflow-preview-early').hidden = !screenId || !policy || policyApproved || Boolean(prototypeProposal);
    el('workflow-preview-early').disabled = activity.busy || !conversationState.selectedModel;
    const screenLink = el('workflow-screen-link') as HTMLAnchorElement;
    screenLink.hidden = !screenId;
    if (screenId) screenLink.href = projectUrl('/?' + new URLSearchParams({ screen: screenId }));

    let next: [action: string, label: string, guidance: string];
    if (!policy && storyFirst) next = proposal && !composing
      ? ['draft-policy', '이 스토리로 정책 초안 만들기', '제안된 스토리를 확인하세요. 바꿀 내용은 아래 대화에 적어 주세요.']
      : ['draft-story', 'AI와 스토리 정리', '누가 어떤 일을 하려는지, 여러 단계를 거쳐 무엇을 얻어야 하는지 대화에 적어 주세요.'];
    else if (!policy && (!fileScreen || screenId)) next = ['draft-policy', 'AI로 정책 초안 만들기', file ?
      '참고 파일을 바탕으로 적용 조건, 사용자 행동과 기대 결과를 정리합니다.' :
      '정책의 목적, 적용 조건, 사용자 행동과 기대 결과를 AI와 정리하세요.'];
    else if (!screenId && screenProposal) next = ['review-screen', '화면 시안 검토', policy ? '화면과 함께 등록할 정책을 확인하세요.' : '파일을 바탕으로 만든 화면 시안을 검토하세요.'];
    else if (!screenId) next = ['prepare-screen', 'AI로 화면 시안 만들기', canPrepareScreen ?
      (file ? '참고 파일을 바탕으로 화면 시안을 만듭니다.' : policy?.story
        ? '사용 흐름에서 이 화면이 맡을 단계와 보여줄 결과를 설명해 주세요.'
        : '원하는 화면을 설명하면 프로젝트 디자인 시스템으로 시안을 만듭니다.') :
      '화면을 만들려면 프로젝트 설정에서 디자인 시스템을 연결해 주세요.'];
    else if (!policyApproved) next = ['review-policy', '정책 열어 검토', prototypeProposal ?
      '합성 동작을 먼저 볼 수 있습니다. 관찰 결과를 기록하려면 이 화면의 정책을 승인하세요.' : '등록한 화면에 연결된 정책 내용을 열어 승인하세요.'];
    else if (prototypeProposal) next = ['preview-prototype', '실행 프로토타입 미리보기', '합성 동작을 확인한 뒤 프로토타입을 등록하세요.'];
    else if (prototypeReady) next = ['run-prototype', '프로토타입 실행', report?.passed ?
      '현재 실행 버전의 관찰 결과를 확인합니다.' : '동작을 확인하고 사례별 관찰 결과를 기록하세요.'];
    else next = ['prepare-prototype', 'AI로 프로토타입 만들기', '승인한 정책의 합성 동작을 확인할 수 있습니다.'];

    const [action, label, guidance] = next;
    const button = el('workflow-next');
    button.dataset.action = action;
    button.textContent = label;
    button.hidden = editing || (action === 'draft-story' && composing);
    button.disabled = activity.busy || (['draft-story', 'draft-policy', 'prepare-screen', 'prepare-prototype'].includes(action) && !conversationState.selectedModel) ||
      (action === 'prepare-screen' && !canPrepareScreen) ||
      ((action === 'draft-story' || action === 'draft-policy') && !file && !composing && !entry.history.some(item => item.role === 'user'));
    el('workflow-guidance').textContent = guidance;
    el('workflow-guidance').hidden = editing;
    const extra = el('workflow-preview-early');
    if (prototypeProposal && !policyApproved) {
      extra.hidden = false;
      extra.textContent = '합성 동작 보기';
      extra.disabled = activity.busy;
    } else if (policyApproved && prototypeReady && !prototypeProposal) {
      extra.hidden = false;
      extra.textContent = '프로토타입 다시 만들기';
    } else extra.textContent = 'AI로 실행 프로토타입 만들기';
  }

  async function changeWorkflow(entry: WorkflowEntry, action: string, fields: Record<string, unknown> = {}) {
    ({ state: workspaceState.state } = await request<{ state: Workspace }>('/api/conversation-workflow', {
      frameId: entry.frameId, conversationId: entry.id, action, ...fields,
    }));
  }

  function prepareWorkflow(entry: WorkflowEntry, action: PrepareAction) {
    const model = conversationState.selectedModel;
    if (!model) return;
    const text = message().value.trim();
    const noticeText: Record<PrepareAction, string> = {
      'draft-story': '캔버스 AI가 사용자 스토리를 정리하고 있습니다.',
      'draft-policy': '확인한 내용으로 정책 초안을 작성하고 있습니다.',
      'prepare-screen': '프로젝트 디자인 시스템으로 화면 시안을 만들고 있습니다.',
      'prepare-prototype': '동작을 확인할 프로토타입을 만들고 있습니다.',
    };
    void shellCommands.perform(noticeText[action], async () => {
      await changeWorkflow(entry, action, { model, effort: (ui['model-effort'] as HTMLSelectElement).value || undefined, text,
        ...(action === 'draft-policy' && entry.proposedStory && { storyDigest: entry.proposedStory.digest }) });
      if (text && conversationsCommands.currentConversation()?.id === entry.id && message().value.trim() === text) {
        message().value = '';
        message().dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (action === 'draft-story') workflowPanels.set(entry.id, true);
      notice('');
      if (conversationsCommands.currentConversation()?.id !== entry.id || !conversationActive() || editState.screenEditing || policyState.reviewFrame) return;
      conversationsCommands.renderHistory();
      composerCommands.renderComposer();
      if (action === 'prepare-prototype') {
        const saved = workspaceState.state.conversations?.[entry.id];
        if (saved?.prototypeProposal) openWorkflowPrototype(saved, true);
      } else {
        const heading = action === 'prepare-screen' ? el('authored-screen-title') : el('workflow-title');
        heading.scrollIntoView({ block: 'nearest' });
        heading.focus({ preventScroll: true });
      }
    });
  }

  // Returns the typed view model for the prototype panel, or undefined without a receipt.
  function renderWorkflowPrototypePanel(entry?: WorkflowEntry): WorkflowPrototypeView | undefined {
    const receipt = entry?.prototypeReceipt;
    if (!entry || !receipt) return;
    const report = workflowVerification(entry);
    return {
      title: receipt.title,
      summary: [workflowPrototypeStatus(entry),
        entry.prototypeCurrent === false ? '제작 대화에서 새 버전을 만드세요.' : '',
        report && '실행 ' + report.version.artifact.slice(0, 8) + ' · 정책 ' + report.version.draftDigest.slice(0, 8),
        report?.at && formatReviewTime(report.at)].filter(Boolean).join(' · '),
      disabled: activity.busy || entry.prototypeCurrent === false,
      chatHref: workflowConversationLink(entry),
    };
  }

  const workflowCases = verificationCases;
  const inputLabels = { empty: '빈 값', whitespace: '공백', valid: '유효한 이름' };
  const stateLabel = (id: string) => workflowStates.find(item => item.id === id)?.label ?? id;

  // Graph layout: straight success path on top, separate error and retry path below.
  const nodeBox: Record<string, [number, number]> = { input: [8, 12], complete: [212, 12], error: [110, 78] };
  const edgeDefs: WorkflowEdgeDef[] = [
    { id: 'valid', from: 'input', to: 'complete', cases: ['valid'], kind: 'ok', d: 'M80 29 H212', label: '유효한 값 제출' },
    { id: 'invalid', from: 'input', to: 'error', cases: ['empty', 'whitespace'], kind: 'error', d: 'M44 46 V95 H110', label: '빈 값·공백' },
    { id: 'retry', from: 'error', to: 'complete', cases: ['retry'], kind: 'ok', d: 'M182 95 H248 V46', label: '수정 후 제출' },
  ];

  const dialog = el('workflow-prototype-dialog') as HTMLDialogElement;
  const dialogView = mountWorkflowDialog(dialog, {
    reset: resetPrototype, register: registerPrototype, verify: verifyPrototype,
  });
  const { frame: prototypeFrame, closeButton, verifyButton } = dialogView;

  const setMachine = mountWorkflowMachine(dialogView.machine, {
    cases: workflowCases, edges: edgeDefs, states: workflowStates, nodeBox, inputLabels, caseText: workflowCaseText,
  }, { select: id => selectWorkflowCase(id) });

  function selectWorkflowCase(id: string) {
    const session = prototypeDialog;
    if (!session) return;
    session.selected = id;
    renderWorkflowMachine();
  }

  function workflowPrototypeDetails(session: PrototypeSession, entry: WorkflowEntry | undefined = workspaceState.state.conversations?.[session.conversationId]) {
    const details = session.preview ? entry?.prototypeProposalDetails : entry?.prototypeDetails;
    return details?.id === session.prototypeId ? details : undefined;
  }

  function workflowCaseForTransition(change: StateChange, previous: StateChange | undefined) {
    return workflowCases.find(item => {
      const [from, to, final] = item.path;
      const [first, second] = item.inputs;
      if (!final) return change.from === from && change.to === to && change.inputClass === first;
      return previous !== undefined && previous.from === from && previous.to === to && previous.inputClass === first &&
        change.from === to && change.to === final && change.inputClass === second;
    });
  }

  function renderWorkflowMachine() {
    const session = prototypeDialog;
    if (!session) return;
    const entry = workspaceState.state.conversations?.[session.conversationId];
    const preview = session.preview;
    const details = workflowPrototypeDetails(session, entry);
    const official = preview ? undefined : workflowVerification(entry);
    const live = details?.live === true;
    const selected = workflowCases.find(item => item.id === session.selected) ?? workflowCases[0]!;
    const actual = session.actual ?? 'input';
    const last = session.last;
    const lastEdge = last && edgeDefs.find(edge => edge.from === last.from && edge.to === last.to && (edge.kind === 'ok') === (last.inputClass === 'valid'));
    const results: Record<string, { passed: boolean; text: string }> = {};
    for (const item of workflowCases) {
      const result = official?.cases.find(entryCase => entryCase.id === item.id);
      if (result) results[item.id] = { passed: result.passed, text: (result.passed ? '통과 · ' : '미통과 · ') + workflowCaseText(result.observed) };
    }
    const status = !details ? '' : !live ? '이 실행 버전에서 실시간 전이를 보려면 프로토타입을 다시 만드세요.' :
      !last ? '현재 상태 · ' + stateLabel(actual) + ' (제출하면 갱신됩니다)' :
      '현재 상태 · ' + stateLabel(actual) + ' · 방금 ' + inputLabels[last.inputClass] + ' 제출 (' + stateLabel(last.from) + ' → ' + stateLabel(last.to) + ')' +
      (session.actualCase ? '' : ' · 연결된 검수 사례 없음');
    const policy = details?.policy;
    const bindings = policy ? Object.values(policy.bindings).some(list => list.length) : false;
    setMachine({
      selected: selected.id, actual, live, lastEdge: lastEdge?.id, results,
      emptyResult: preview ? '등록 후 검수' : '저장된 검수 없음',
      bindings: policy?.bindings ?? {},
      actualStatus: status,
      bindingNote: !policy ? '현재 정책 버전과 연결된 Gherkin을 확인할 수 없습니다.' : bindings ? '' :
        '이 정책에는 사례 연결 태그(@workflow-empty 등)가 없습니다. 시나리오와 사례는 자동으로 연결하지 않습니다.',
      policy: policy ? { source: policy.source, digest: details!.draftDigest } : undefined,
    });
  }

  function workflowCaseText(flags: unknown) {
    if (typeof flags === 'string') return flags;
    const observed = flags as { error?: unknown; complete?: unknown } | null | undefined;
    return (observed?.error ? '이름 오류 표시' : '이름 오류 미표시') + ' · ' +
      (observed?.complete ? '신청 완료 표시' : '신청 완료 미표시');
  }

  function renderWorkflowDialog() {
    if (!prototypeDialog) return;
    const { conversationId, prototypeId, preview, loaded, error } = prototypeDialog;
    const entry = workspaceState.state.conversations?.[conversationId];
    if (!entry) {
      dialogView.set({ loading: !loaded });
      return;
    }
    const prototype = preview ? entry.prototypeProposal : entry.prototypeReceipt;
    const report = preview ? undefined : workflowVerification(entry);
    const isApproved = Boolean(entry.screenReceipt && policyCommands.approved(entry.screenReceipt.id));
    const current = prototype?.id === prototypeId && (preview ? entry.prototypeProposalCurrent !== false : entry.prototypeCurrent !== false);
    const policyDigest = preview ? (prototype as typeof entry.prototypeProposal)?.draftDigest : (report?.version.draftDigest ?? work(entry.screenReceipt?.id).draft?.digest);
    const version = (preview ? (prototype as typeof entry.prototypeProposal)?.artifact : report?.version.artifact) ?? prototypeId.replace(/^proto-/, '');
    const disabled = !current || !loaded || activity.busy;
    dialogView.set({
      title: prototype?.title ?? entry.screenReceipt?.title ?? '프로토타입',
      loading: !loaded,
      meta: '합성 동작 · ' + (preview ? '등록 전' : '실행 버전 ' + version.slice(0, 8)) +
        (policyDigest ? ' · 정책 ' + policyDigest.slice(0, 8) : ''),
      status: error || (!current ? '이 실행 버전이 변경됐습니다.' :
        !loaded ? '프로토타입을 불러오는 중입니다.' : preview ? (isApproved ? '등록 후 사례별 검수를 실행합니다.' : '등록과 공식 검수는 정책 승인 후 가능합니다.') :
        activity.busy ? '프로토타입에서 사례를 실행하거나 저장 중입니다.' :
        report ? [prototypeObservationStatus(report), '사례 ' + report.cases.length + '/' + workflowCases.length,
          report.at && formatReviewTime(report.at)].filter(Boolean).join(' · ') : workflowPrototypeStatus(entry)),
      register: preview,
      verify: !preview,
      disabled: disabled || !isApproved,
      resetDisabled: disabled,
    });
    renderWorkflowMachine();
  }

  function workflowPrototypeUrl(session: PrototypeSession) {
    // Each navigation gets its own channel; events from an earlier page can never match it.
    session.channel = [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('');
    session.actual = 'input';
    session.actualCase = undefined;
    session.last = undefined;
    session.lastSeq = 0;
    return projectUrl('/frame?' + new URLSearchParams({ workflow: session.conversationId, prototype: session.prototypeId, channel: session.channel }));
  }

  function openWorkflowPrototype(entry: WorkflowEntry, preview = false) {
    const candidate = preview ? entry.prototypeProposal : entry.prototypeReceipt;
    if (!candidate) return;
    prototypeDialog = {
      conversationId: entry.id, prototypeId: candidate.id, preview, loaded: false, trigger: document.activeElement as HTMLElement | null, selected: 'empty',
      channel: '', actual: 'input', actualCase: undefined, last: undefined, lastSeq: 0,
    };
    prototypeFrame.src = workflowPrototypeUrl(prototypeDialog);
    if (!dialog.open) dialog.showModal();
    renderWorkflowDialog();
    closeButton.focus();
  }

  function observeWorkflowCases(session: PrototypeSession) {
    const source = prototypeFrame.contentWindow;
    const runId = crypto.randomUUID();
    const channel = session.channel;
    const live = workflowPrototypeDetails(session)?.live;
    return new Promise<unknown[]>((resolve, reject) => {
      const controller = new AbortController();
      const cleanup = () => {
        clearTimeout(timer);
        controller.abort();
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error('프로토타입이 응답하지 않았습니다. 처음부터 실행해 다시 검수하세요.'));
      }, 7000);
      window.addEventListener('message', (event: MessageEvent<MessagePayloadOnWire<WorkflowFrameMessage> | null>) => {
        const { data } = event;
        if (event.source !== source || event.origin !== 'null' || data?.type !== 'policy-canvas:prototype-verification' ||
            data.runId !== runId || !Array.isArray(data.observations) ||
            (live && data.channel !== channel)) return;
        cleanup();
        if (prototypeDialog !== session || session.channel !== channel) reject(new Error('실행이 바뀌었습니다.'));
        else resolve(data.observations);
      }, { signal: controller.signal });
      source!.postMessage({ type: 'policy-canvas:verify-prototype', runId, channel } satisfies WorkflowVerifyCommand, '*');
    });
  }

  function cancelWorkflowPolicy() {
    workflowPolicyEditor = undefined;
    composerCommands.renderComposer();
    el('edit-workflow-policy').focus();
  }

  function submitWorkflowPolicy(source: string) {
    const entry = conversationsCommands.currentConversation();
    if (!entry || entry.id !== workflowPolicyEditor) return;
    void shellCommands.perform('정책 원문을 저장하고 있습니다.', async () => {
      await changeWorkflow(entry, 'save-policy', { source });
      workflowPolicyEditor = undefined;
      notice('정책 원문을 저장했습니다.');
    });
  }

  function mount() {
    el('workflow-toggle').addEventListener('click', () => {
      const entry = conversationsCommands.currentConversation();
      if (!entry) return;
      workflowPanels.set(entry.id, true);
      composerCommands.renderComposer();
      el('workflow-title').focus({ preventScroll: true });
    });

    el('workflow-collapse').addEventListener('click', () => {
      const entry = conversationsCommands.currentConversation();
      if (!entry) return;
      workflowPanels.set(entry.id, el('workflow-details').hidden);
      composerCommands.renderComposer();
    });

    el('workflow-next').addEventListener('click', () => {
      const entry = conversationsCommands.currentConversation();
      if (!entry) return;
      const { action } = el('workflow-next').dataset;
      if (action === 'review-screen') {
        el('screen-authoring-card').scrollIntoView({ block: 'nearest' });
        el('register-authored-screen').focus({ preventScroll: true });
      } else if (action === 'review-policy') location.assign(workflowDraftLink(entry.screenReceipt!.id));
      else if (action === 'preview-prototype' || action === 'run-prototype') openWorkflowPrototype(entry, action === 'preview-prototype');
      else prepareWorkflow(entry, action as PrepareAction);
    });

    el('workflow-preview-early').addEventListener('click', () => {
      const entry = conversationsCommands.currentConversation();
      if (!entry) return;
      if (entry.prototypeProposal && entry.prototypeProposalCurrent !== false) openWorkflowPrototype(entry, true);
      else prepareWorkflow(entry, 'prepare-prototype');
    });

    el('open-workflow-policy-document').addEventListener('click', event => {
      const policy = conversationsCommands.currentConversation()?.workflowPolicy;
      if (policy) reviewCommands.openPolicyDocument(policy.title, policy.source, event.currentTarget as HTMLElement);
    });

    el('edit-workflow-policy').addEventListener('click', () => {
      const entry = conversationsCommands.currentConversation();
      if (!entry?.workflowPolicy) return;
      workflowPolicyEditor = entry.id;
      policyEditor.setSource(entry.workflowPolicy.source);
      composerCommands.renderComposer();
      policyEditor.focus();
    });

    window.addEventListener('message', event => {
      const session = prototypeDialog;
      if (!session?.loaded || event.source !== prototypeFrame.contentWindow || event.origin !== 'null' ||
          workflowPrototypeDetails(session)?.live !== true) return;
      const change = parseStateEvent(event.data, session.channel) as StateChange | undefined;
      // Only the next event of the current page, starting from the state we already show.
      if (!change || change.seq !== session.lastSeq + 1 || change.from !== session.actual) return;
      session.actualCase = workflowCaseForTransition(change, session.last)?.id;
      if (session.actualCase) session.selected = session.actualCase;
      session.lastSeq = change.seq;
      session.actual = change.to;
      session.last = change;
      renderWorkflowMachine();
    });

    dialog.addEventListener('close', () => {
      const trigger = prototypeDialog?.trigger;
      prototypeDialog = undefined;
      prototypeFrame.removeAttribute('src');
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    });

    prototypeFrame.addEventListener('load', () => {
      if (!prototypeDialog) return;
      prototypeDialog.loaded = true;
      renderWorkflowDialog();
    });
  }

  function resetPrototype() {
    if (!prototypeDialog) return;
    prototypeDialog.loaded = false;
    prototypeDialog.error = '';
    prototypeFrame.src = workflowPrototypeUrl(prototypeDialog);
    renderWorkflowDialog();
  }

  function registerPrototype() {
    const session = prototypeDialog;
    const entry = session && workspaceState.state.conversations?.[session.conversationId];
    if (!session || !entry) return;
    session.error = '';
    void shellCommands.perform('', async () => {
      try {
        await changeWorkflow(entry, 'register-prototype', { prototypeId: session.prototypeId });
        if (prototypeDialog === session) {
          session.preview = false;
          const receipt = workspaceState.state.conversations![entry.id]!.prototypeReceipt!;
          if (session.prototypeId !== receipt.id) {
            session.prototypeId = receipt.id;
            session.loaded = false;
            prototypeFrame.src = workflowPrototypeUrl(session);
          }
        }
      } catch (error) { if (prototypeDialog === session) session.error = (error as Error).message; }
    }).then(() => {
      if (prototypeDialog !== session || session.preview) return;
      (verifyButton.disabled ? closeButton : verifyButton).focus();
    });
  }

  function verifyPrototype() {
    const session = prototypeDialog;
    const entry = session && workspaceState.state.conversations?.[session.conversationId];
    if (!session || !entry) return;
    session.error = '';
    void shellCommands.perform('', async () => {
      try {
        const observations = await observeWorkflowCases(session);
        await changeWorkflow(entry, 'run-verification', { prototypeId: session.prototypeId, observations });
      } catch (error) { if (prototypeDialog === session) session.error = (error as Error).message; }
    });
  }

  return {
    conversationWorkflow,
    mount,
    openSelectedPrototype() {
      const entry = workflowForScreen(navigationState.selected);
      if (entry) openWorkflowPrototype(entry);
    },
    renderConversationWorkflow,
    usesStoryDiscussion,
    submitStory(entry?: WorkflowEntry) { prepareWorkflow(entry as WorkflowEntry, 'draft-story'); },
    renderWorkflowDialog,
    renderWorkflowPrototypePanel,
    workflowConversationLink,
    workflowDraftLink,
    workflowForScreen,
    workflowPanels,
    workflowPrototypeStatus,
  };
}
