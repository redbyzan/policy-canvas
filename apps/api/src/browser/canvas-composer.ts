import { mountConversationComposer, mountConversationModelPicker } from './canvas-react/canvas.js';
import { createDialogueRequests } from './composer-dialogue.js';
import {
  boardAction,
  conversationActive,
  conversationLibrary,
  dialogueTarget,
  notice,
  policyTarget,
  request,
  ui,
  work,
} from './canvas-context.js';
import {
  activity,
  conversationState,
  defaultMessageGuide,
  editState,
  navigationState,
  policyState,
  workspaceState,
  type DialoguePending,
} from './canvas-state.js';
import { designPropertyLabel } from './composer-edit.mjs';
import {
  isSuggestionKey,
  isVirtualSpace,
  suggestedComposerText,
  supportsSpaceAcceptance,
} from './composer-suggestion.js';
import {
  labelWithEffort,
  modelEffortKey,
  modelSelection,
  modelProviders,
  modelStatusLabel,
  modelStorageKey,
  modelsReady,
  requestedPolicyDraft,
  type ComposerModel,
  type ModelsResponse,
} from './composer-model.js';

import type { Frame, Draft } from '../../../../lib/policy.mjs';
import type { Conversation, ScreenWork } from '../workspace.js';
import type { createConversations } from './canvas-conversation-flow.js';
import type { createNavigation } from './canvas-navigation.js';

type DialogueOptions = Parameters<typeof createDialogueRequests>[0];
type AuthoringAction = 'open' | 'create' | 'revise';
type ComposerOptions = {
  areaCommands: DialogueOptions['areaCommands'] & {
    renderAreaContext: () => void;
    renderScreenEdit: () => void;
    openScreenEditConversation: () => unknown;
    screenEditConversations: (id: string) => unknown[];
  };
  attachmentsCommands: DialogueOptions['attachmentsCommands'] & {
    renderAttachments: (frameId: string | undefined, pending: boolean, hidden: boolean) => void;
  };
  authoringCommands: { renderScreenAuthoring: (frameId: string | undefined) => void };
  conversationsCommands: ReturnType<typeof createConversations>;
  navigationCommands: Pick<ReturnType<typeof createNavigation>, 'openTab' | 'setChatControl'>;
  policyCommands: {
    approved: (id?: string) => boolean;
    currentDraft: (id?: string) => boolean;
    setPolicy: (id?: string) => void;
  };
  reviewCommands: Omit<DialogueOptions['reviewCommands'], 'openSavedDraftReview'> & {    openSavedDraftReview: (frameId: string) => boolean;
    inspectionFor: (frameId: string | undefined) => { source: string } | undefined;
    setInlinePolicy: (id: string, source: string | undefined) => void;
    setApproval: (view: { hidden: boolean; disabled: boolean }) => void;
  };
  shellCommands: DialogueOptions['shellCommands'] & { renderWork: () => void };
  workflowCommands: {
    workflowPanels: Map<string, boolean>;
    conversationWorkflow: (entry?: Conversation) => boolean;
    usesStoryDiscussion: (entry?: Conversation) => boolean;
    renderConversationWorkflow: (entry: Conversation | undefined, allowed: boolean) => void;
    submitStory: (entry?: Conversation) => void;
  };
};
type AuthoringView = {
  workflowEntry?: Conversation; frame?: Frame; frameId?: string; pending?: DialoguePending;
  draft?: Draft; chat: Conversation | ScreenWork; reviewing: boolean;
};

const el = (id: string) => ui[id]!;
const frameFor = (id: string | undefined) => id === undefined ? undefined : navigationState.frames.get(id);

export function createComposer({
  areaCommands,
  attachmentsCommands,
  authoringCommands,
  conversationsCommands,
  navigationCommands,
  policyCommands,
  reviewCommands,
  shellCommands,
  workflowCommands,
}: ComposerOptions) {
  const acceptedSuggestions = new Map<string, number>();
  const talk = ui.talk as HTMLFormElement;
  const message = () => ui.message as HTMLTextAreaElement;
  const allowSpaceForSuggestion = supportsSpaceAcceptance(navigator);
  let composing = false;
  let composerView: ReturnType<typeof mountConversationComposer>;
  let modelPicker: ReturnType<typeof mountConversationModelPicker>;
  const { sendDialogue, stopDialogue, chooseEditScope } = createDialogueRequests({
    areaCommands, attachmentsCommands, conversationsCommands, reviewCommands, shellCommands,
    modelSelection: () => modelPicker.get(),
    renderComposer,
  });

  function composerSuggestion() {
    if (!conversationActive() || activity.busy || policyState.reviewFrame || editState.screenEditing || message().value || attachmentsCommands.attachmentDrafts.get(conversationsCommands.conversationKey())?.length) return;
    const id = dialogueTarget();
    const history = conversationsCommands.chatWork(id).history;
    if (acceptedSuggestions.get(conversationsCommands.conversationKey()) !== history.length) {
      return suggestedComposerText(frameFor(id), history);
    }
  }

  function acceptComposerSuggestion(event: Event) {
    if (composing) return false;
    const text = composerSuggestion();
    if (!text) return false;
    event.preventDefault();
    acceptedSuggestions.set(conversationsCommands.conversationKey(), conversationsCommands.chatWork().history.length);
    message().value = text;
    message().setSelectionRange(text.length, text.length);
    message().dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }

  function usesStoryInput() {
    const entry = conversationsCommands.currentConversation();
    const key = conversationsCommands.conversationKey(dialogueTarget(), false);
    return !editState.screenEditing && workflowCommands.usesStoryDiscussion(entry) &&
      !attachmentsCommands.attachmentDrafts.get(key)?.length;
  }

  function renderComposer() {
    const frameId = dialogueTarget();
    const frame = frameFor(frameId) ?? (conversationsCommands.isProjectPolicyConversation(conversationsCommands.currentConversation(frameId)) ? workspaceState.projectPolicyContext : undefined);
    areaCommands.renderAreaContext();
    const record = work(frameId);
    const chat = conversationsCommands.chatWork(frameId);
    const { draft } = record;
    const confirmed = policyCommands.approved(frameId);
    const valid = policyCommands.currentDraft(frameId);
    const reviewing = Boolean(draft && policyState.reviewFrame === frameId);
    const pending = conversationState.dialoguePending?.key === conversationsCommands.conversationKey(frameId) ? conversationState.dialoguePending : undefined;
    const feedback = conversationState.dialogueFeedback.get(conversationsCommands.conversationKey(frameId));
    navigationCommands.setChatControl({ reviewing, editing: Boolean(editState.screenEditing), disabled: !frame && !navigationState.selected });
    el('conversation-tools').hidden = Boolean(!conversationActive() || editState.screenEditing || reviewing);
    el('new-conversation').disabled = activity.busy || !navigationState.selected;
    const draftChat = el('open-draft-conversation');
    draftChat.hidden = !navigationState.selected || !areaCommands.screenEditConversations(navigationState.selected).length;
    draftChat.disabled = activity.busy;
    if (el('conversation-tools').hidden && el('conversation-list').matches(':popover-open')) el('conversation-list').hidePopover();
    const storyDiscussion = usesStoryInput();
    const action = pending ? '중지' : editState.screenEditing ? '시안 만들기' : storyDiscussion ? '스토리 의견 보내기' : '보내기';
    const disabled = pending ? pending.cancelling : activity.busy || !conversationState.selectedModel || !frame || Boolean(editState.openingAreaRequest) || (editState.screenEditing
      ? !editState.screenEditing.selected ||
        (editState.screenEditing.original && editState.screenEditing.editor.property !== 'html-area') || !message().value.trim()
      : !message().value.trim() && !attachmentsCommands.attachmentDrafts.get(conversationsCommands.conversationKey(frameId, false))?.length);
    const suggestion = composerSuggestion();
    composerView.set({
      action, disabled: Boolean(disabled), pending: Boolean(pending), suggestion: suggestion ?? '',
      placeholder: suggestion || conversationState.messageGuide,
      hint: allowSpaceForSuggestion ? '제안 입력 · 스페이스' : '제안 입력 · Tab 또는 →',
    });
    attachmentsCommands.renderAttachments(frameId, Boolean(pending), Boolean(editState.screenEditing));
    el('history').toggleAttribute('data-has-draft', Boolean(message().value) || (!editState.screenEditing && Boolean(attachmentsCommands.attachmentDrafts.get(conversationsCommands.conversationKey(frameId, false))?.length)));
    areaCommands.renderScreenEdit();
    authoringCommands.renderScreenAuthoring(frameId);
    el('ai-progress').hidden = !pending && !feedback;
    el('ai-progress').toggleAttribute('data-working', Boolean(pending && !pending.cancelError));
    el('ai-progress').classList.toggle('error', Boolean(pending?.cancelError || (feedback && !feedback.stopped)));
    el('ai-progress').textContent = feedback?.message || pending?.cancelError ||
      (pending?.cancelling ? '응답을 중지하고 있습니다.' :
        pending?.intent === 'propose' ? '정책 초안을 작성하고 있습니다.' :
          pending?.intent === 'design' ? 'AI가 화면 시안을 만들고 있습니다.' : 'AI가 답변하고 있습니다.');
    conversationsCommands.renderLatestResponse();
    const workflowEntry = conversationsCommands.currentConversation(frameId);
    const workflowAllowed = Boolean(workflowEntry && frame && (workspaceState.screenAuthoring || conversationsCommands.isProjectPolicyConversation(workflowEntry)) && !editState.screenEditing && !reviewing &&
      (!workflowEntry.screenReceipt || workflowEntry.workflowPolicy || workflowEntry.canvasFileId));
    workflowCommands.renderConversationWorkflow(workflowEntry, workflowAllowed);
    renderPolicyAuthoring({ workflowEntry, frame, frameId, pending, draft, chat, reviewing });
    const recommendedPolicyId = chat.history.at(-1)?.recommendedPolicyId;
    const recommendation = recommendedPolicyId ? workspaceState.policies.get(recommendedPolicyId) : undefined;
    el('ai-recommendation').hidden = Boolean(editState.screenEditing || pending) || !recommendation;
    el('ai-recommendation-title').textContent = recommendation?.title ?? '';
    el('panel-ai').toggleAttribute('data-reviewing', reviewing);
    if ((!conversationActive() || reviewing) && el('model-picker').matches(':popover-open')) el('model-picker').hidePopover();
    el('conversation-history').hidden = reviewing || el('panel-ai').hasAttribute('data-area-manual');
    talk.hidden = reviewing;
    el('ai-draft').hidden = !reviewing;
    el('open-ai-draft').hidden = Boolean(editState.screenEditing || workflowCommands.conversationWorkflow(workflowEntry)) || !draft;
    el('open-ai-draft').disabled = activity.busy;
    el('open-ai-draft').textContent = confirmed ? '승인된 정책 보기' : '초안 검토';
    const inspected = reviewCommands.inspectionFor(frameId);
    const base = draft?.base ?? (record.previous ? { markdown: record.previous } : null);
    el('ai-draft-title').textContent = draft?.title ?? '';
    el('ai-draft-version').textContent = draft?.digest ? '정책 버전 ' + draft.digest.slice(0, 8) : '';
    const draftSource = inspected?.source ?? (confirmed || !valid ? draft?.source : undefined);
    const savedDraft = policyState.savedDraft;
    const justSaved = Boolean(draft && savedDraft?.frameId === frameId && savedDraft?.digest === draft.digest);
    el('ai-draft-status').textContent = confirmed ? '정책 승인됨' : valid ? (justSaved ? '초안 저장됨 · 승인 대기' : '정책 초안') : '화면 버전 변경';
    const reviewAuthoring = workflowEntry?.policyAuthoring;
    const reviewQuestions = draft && reviewAuthoring?.draftDigest === draft.digest ? reviewAuthoring?.openQuestions ?? [] : [];
    el('ai-draft-questions').hidden = !reviewing || !reviewQuestions.length;
    el('ai-draft-question-list').replaceChildren(...reviewQuestions.map(text => Object.assign(document.createElement('li'), { textContent: text })));
    el('ai-draft-base').hidden = !base;
    el('ai-draft-base-title').textContent = base && 'title' in base && base.title ? '수정 기준 · ' + base.title : '이전 정책';
    reviewCommands.setInlinePolicy('ai-draft-base-source', base?.markdown);
    const before = new Set(base?.markdown.split(/\r?\n/).map(line => line.trim().replace(/^-\s+/, '')) ?? []);
    const changes = draft?.source.split('\n').map(line => line.trim())
      .filter(line => /^(조건|만일|그러면|그리고) /.test(line) && !before.has(line)) ?? [];
    const changedSteps = document.createElement(changes.length ? 'ul' : 'p');
    if (changes.length) for (const text of changes) {
      const item = document.createElement('li');
      item.textContent = text;
      changedSteps.append(item);
    }
    else changedSteps.textContent = '바뀐 단계가 없습니다.';
    el('ai-draft-diff').replaceChildren(changedSteps);
    for (const mode of ['changes', 'source', 'preview']) {
      el('ai-show-' + mode).setAttribute('aria-pressed', String(mode === policyState.reviewMode));
    }
    el('ai-draft-changes').hidden = policyState.reviewMode !== 'changes';
    const sourceSelected = policyState.reviewMode === 'source';
    const sourceUnavailable = valid && !confirmed && !inspected;
    const failure = policyState.inspectionFailure?.frameId === frameId ? policyState.inspectionFailure : undefined;
    const sourceFailed = failure && failure.digest === draft?.digest && failure.revision === workspaceState.state.revision;
    el('ai-draft-source').hidden = !sourceSelected || sourceUnavailable;
    if (reviewing && !el('ai-draft-source').hidden) reviewCommands.setInlinePolicy('ai-draft-source', draftSource);
    el('ai-source-feedback').hidden = !reviewing || !sourceSelected || !sourceUnavailable;
    el('ai-source-message').textContent = sourceFailed ? failure.message
      : activity.busy ? '정책 내용을 불러오는 중입니다.' : '승인할 정책 내용을 불러오세요.';
    el('retry-ai-source').hidden = activity.busy;
    const canExpandSource = conversationActive() && reviewing && sourceSelected && !sourceUnavailable && draftSource;
    el('ai-source-expand').hidden = !canExpandSource;
    el('ai-preview-actions').hidden = policyState.reviewMode !== 'preview';
    const baseId = draft?.base?.id;
    const baseRule = baseId ? workspaceState.policies.get(baseId) : undefined;
    const nearby = [frameId, ...conversationsCommands.chatReferences(frameId)];
    const baseScenario = baseRule?.scenarios.find(candidate => nearby.includes(candidate.frameId)) ?? baseRule?.scenarios[0];
    el('ai-run-base').hidden = !baseScenario || conversationLibrary;
    el('ai-run-base').dataset.scenario = baseScenario?.id ?? '';
    el('ai-run-base').dataset.frameId = baseScenario?.frameId ?? '';
    el('ai-revise').disabled = activity.busy || !frame;
    reviewCommands.setApproval({ hidden: !valid || confirmed, disabled: activity.busy || !inspected });
    el('ai-send-development-request').hidden = !confirmed;
    el('ai-send-development-request').disabled = activity.busy;
    el('ai-approval-hint').hidden = !valid || confirmed || Boolean(inspected);
    el('ai-approval-hint').textContent = sourceFailed
      ? '정책을 다시 연 뒤 승인하세요.' : '승인하려면 정책 내용을 먼저 여세요.';
    const revisionBase = conversationsCommands.chatBase(frameId);
    el('revision-base').hidden = Boolean(editState.screenEditing) || !revisionBase;
    el('revision-base-name').textContent = revisionBase?.title ?? '';
  }

  function renderPolicyAuthoring({ workflowEntry, frame, frameId, pending, draft, chat, reviewing }: AuthoringView) {
    const authoring = workflowEntry?.policyAuthoring;
    const propose = el('talk-propose');
    const revise = el('talk-revise');
    const wrapper = el('policy-authoring-actions');
    const plain = Boolean(editState.screenEditing || pending || workflowEntry?.projectChat || workflowCommands.conversationWorkflow(workflowEntry));
    if (!authoring) {
      wrapper.hidden = !!plain || chat.history.at(-1)?.draftReady !== true;
      for (const id of ['policy-authoring-area', 'policy-authoring-question', 'policy-authoring-open-questions', 'policy-authoring-hint']) el(id).hidden = true;
      revise.hidden = true;
      propose.hidden = wrapper.hidden;
      propose.disabled = activity.busy || !conversationState.selectedModel || !frame;
      propose.textContent = draft ? '수정 초안 작성' : '정책 초안 작성';
      propose.classList.remove('primary');
      return;
    }
    const show = Boolean(frame && !editState.screenEditing && !reviewing);
    const waiting = authoring.pending;
    const key = conversationsCommands.conversationKey(frameId);
    const failure = !conversationState.ready && conversationState.policyStartFailures.get(key);
    const questions = authoring.openQuestions ?? [];
    const lastUser = [...chat.history].reverse().find(item => item.role === 'user')?.text ?? '';
    const emphasize = !draft && chat.history.at(-1)?.role === 'assistant' && requestedPolicyDraft(lastUser);
    wrapper.hidden = !show;
    el('policy-authoring-area').hidden = !(show && authoring.selection?.label);
    el('policy-authoring-area').textContent = authoring.selection?.label ? '시안 영역 · ' + authoring.selection.label : '';
    el('policy-authoring-question').hidden = !(show && waiting?.question);
    el('policy-authoring-question').textContent = waiting?.question ? 'AI 질문 · ' + waiting.question + ' 아래 입력창에 답변해 주세요.' : '';
    el('policy-authoring-open-questions').hidden = !(show && questions.length);
    el('policy-authoring-open-questions').replaceChildren(...questions.map(text => Object.assign(document.createElement('li'), { textContent: text })));
    const hint = failure || (!conversationState.selectedModel ? 'AI 모델을 선택한 뒤 초안을 작성할 수 있습니다.' : '');
    el('policy-authoring-hint').hidden = !(show && hint) || Boolean(pending);
    el('policy-authoring-hint').textContent = hint;
    el('policy-authoring-hint').classList.toggle('error', Boolean(failure));
    propose.hidden = !show || Boolean(pending) || Boolean(waiting);
    propose.disabled = activity.busy || !frame;
    propose.textContent = draft ? '저장된 정책 초안 열기' : failure ? '정책 초안 다시 작성' : '정책 초안 작성';
    propose.classList.toggle('primary', emphasize || !draft);
    propose.classList.toggle('secondary', !(emphasize || !draft));
    revise.hidden = !show || Boolean(pending) || Boolean(waiting) || !draft;
    revise.disabled = activity.busy || !frame;
    revise.setAttribute('aria-label', '저장된 초안 수정');
  }

  async function ensureModelReady(frameId: string) {
    const key = conversationsCommands.conversationKey(frameId);
    if (!conversationState.ready) {
      try { await loadModels(true); } catch { /* The visible hint below explains the retry. */ }
    }
    if (conversationState.ready) {
      conversationState.policyStartFailures.delete(key);
      if (conversationState.selectedModel) return true;
      openModelPicker();
      return false;
    }
    conversationState.policyStartFailures.set(key, 'AI 모델에 연결하지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.');
    renderComposer();
    return false;
  }

  async function proposeFromAuthoring(action: AuthoringAction) {
    const frameId = dialogueTarget();
    if (!frameId || activity.busy) return;
    const entry = conversationsCommands.currentConversation(frameId);
    const draft = work(frameId).draft;
    if (action === 'open') {
      if (!reviewCommands.openSavedDraftReview(frameId)) renderComposer();
      return;
    }
    if (!(await ensureModelReady(frameId))) return;
    if (entry?.id !== conversationsCommands.currentConversation(frameId)?.id) return;
    conversationState.policyStartFailures.delete(conversationsCommands.conversationKey(frameId));
    sendDialogue('propose', undefined, action === 'revise'
      ? { draftAction: 'revise', draftDigest: draft?.digest, includeMessage: true }
      : { draftAction: 'create', includeMessage: true });
  }

  function renderContext() {
    const id = dialogueTarget();
    const refs = conversationsCommands.chatReferences(id);
    el('work-context').hidden = !conversationActive() || !id;
    const title = frameFor(id)?.title ?? '';
    el('ai-target-name').textContent = title;
    el('conversation-target').textContent = title;
    el('conversation-target').title = title;
    el('selection-actions').hidden = navigationState.selected === id || !navigationState.selected;
    el('other-selection').textContent = frameFor(navigationState.selected)?.title ?? '';
    el('add-reference').disabled = Boolean(navigationState.selected && refs.includes(navigationState.selected)) || refs.length >= 5;
    el('switch-target').disabled = activity.busy;
    el('reference-list').replaceChildren(...refs.map(ref => {
      const name = navigationState.frames.get(ref)?.title ?? ref;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = name + ' ×';
      button.setAttribute('aria-label', name + ' 참고 제거');
      button.addEventListener('click', () => {
        policyState.referenceFrames.set(conversationsCommands.conversationKey(id, false), refs.filter(item => item !== ref));
        shellCommands.renderWork();
      });
      return button;
    }));
    boardAction('workspace:context', { target: conversationActive() ? id : null, references: conversationActive() ? refs : [] });
  }

  let availableModels: ComposerModel[] = [];
  function selectModel(model: ComposerModel | undefined, fallback?: string) {
    conversationState.selectedModel = model?.id ?? '';
    modelPicker.set(modelSelection(model, localStorage, fallback));
  }

  function chooseModel(id: string) {
    const model = availableModels.find(item => item.id === id);
    if (!model) return false;
    selectModel(model);
    localStorage.setItem(modelStorageKey, id);
    shellCommands.renderWork();
    return true;
  }

  function openModelPicker() {
    const trigger = el('model');
    trigger.focus({ preventScroll: true });
    if (!el('model-picker').matches(':popover-open')) trigger.click();
  }

  async function loadModels(refresh = false) {
    modelPicker.set({ refreshing: true });
    try {
      const data = await request<ModelsResponse>('/api/models' + (refresh ? '?refresh=1' : ''));
      conversationState.ready = modelsReady(data);
      availableModels = conversationState.ready ? data.models : [];
      const savedId = localStorage.getItem(modelStorageKey);
      const saved = availableModels.find(model => model.id === savedId);
      const status = modelStatusLabel(data.status);
      modelPicker.set({
        models: availableModels, providers: modelProviders(data.providers),
        status: conversationState.ready ? '' : status,
      });
      selectModel(saved, conversationState.ready ? '모델 선택' : status);
      shellCommands.renderWork();
    } finally { modelPicker.set({ refreshing: false }); }
  }

  function openDialogue() {
    if (navigationState.target || !conversationsCommands.restoreConversation()) navigationCommands.openTab('ai');
    if (!talk.hidden && !allowSpaceForSuggestion && !matchMedia('(pointer: coarse)').matches) {
      message().focus({ preventScroll: true });
    }
  }

  function loadComposer() {
    message().value = conversationState.messageDrafts.get(conversationsCommands.conversationKey()) ?? '';
    const entry = conversationsCommands.currentConversation();
    conversationState.messageGuide = editState.screenEditing ? (editState.screenEditing.editor.property === 'html-area' ? '선택한 영역에서 바꿀 내용을 적어 주세요.'
      : designPropertyLabel(editState.screenEditing.editor.property) + ' 변경을 설명해 주세요.') :
      entry?.projectChat ? '메시지를 입력하세요.' :
        conversationsCommands.isProjectPolicyConversation(entry) ? '정할 정책이나 다음 작업을 AI에게 설명해 주세요.' : defaultMessageGuide;
  }

  function mount() {
    composerView = mountConversationComposer(
      el('conversation-input-slot'), el('conversation-send-slot'), defaultMessageGuide,
      {
        input: () => {
          const entry = conversationsCommands.currentConversation();
          if (entry && message().value.trim() && workflowCommands.conversationWorkflow(entry)) workflowCommands.workflowPanels.set(entry.id, false);
          conversationState.messageDrafts.set(conversationsCommands.conversationKey(), message().value);
          renderComposer();
        },
        composition: value => { composing = value; },
        beforeInput: event => {
          if (isVirtualSpace(event, allowSpaceForSuggestion)) acceptComposerSuggestion(event);
        },
        keyDown: event => {
          if (isSuggestionKey(event, allowSpaceForSuggestion) && acceptComposerSuggestion(event)) return;
          if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
          if (matchMedia('(pointer: coarse)').matches) return;
          event.preventDefault();
          if (!conversationState.dialoguePending && !composerView.send.disabled) talk.requestSubmit(composerView.send);
        },
        stop: () => { if (conversationState.dialoguePending) void stopDialogue(); },
      },
    );
    ui.message = composerView.message;
    const popover = el('model-picker');
    modelPicker = mountConversationModelPicker(el('conversation-model-slot'), popover, {
      refresh: () => { void loadModels(true).catch(error => notice(error instanceof Error ? error.message : String(error), true)); },
      select: id => {
        if (!chooseModel(id)) return;
        if (modelPicker.get().efforts.length) {
          el('model-effort').focus({ preventScroll: true });
          return;
        }
        popover.hidePopover();
        el('model').focus({ preventScroll: true });
      },
      effort: effort => {
        const model = availableModels.find(item => item.id === modelPicker.get().model);
        if (!model) return;
        if (effort) localStorage.setItem(modelEffortKey(model.id), effort);
        else localStorage.removeItem(modelEffortKey(model.id));
        modelPicker.set({ effort, label: labelWithEffort(model.label, effort) });
      },
    });
    ui.model = el('conversation-model-slot').querySelector('button')!;
    ui['model-effort'] = popover.querySelector('select')!;

    el('open-draft-conversation').addEventListener('click', () => areaCommands.openScreenEditConversation());

    el('add-reference').addEventListener('click', () => {
      const id = policyTarget();
      const refs = conversationsCommands.chatReferences(id);
      if (!navigationState.selected || navigationState.selected === id || refs.includes(navigationState.selected) || refs.length >= 5) return;
      policyState.referenceFrames.set(conversationsCommands.conversationKey(id, false), [...refs, navigationState.selected]);
      shellCommands.renderWork();
    });

    el('switch-target').addEventListener('click', () => {
      if (!navigationState.selected || activity.busy) return;
      conversationsCommands.saveHistoryPosition();
      navigationState.target = navigationState.selected;
      conversationState.activeConversationId = undefined;
      conversationsCommands.rememberConversation('screen:' + navigationState.target, navigationState.target);
      policyState.editingFrame = undefined;
      policyState.inspection = undefined;
      policyState.reviewFrame = undefined;
      policyState.reviewMode = 'changes';
      policyState.candidateId = undefined;
      policyCommands.setPolicy(undefined);
      const search = el('policy-search') as HTMLInputElement;
      search.value = '';
      loadComposer();
      navigationCommands.openTab(navigationState.tab);
    });

    talk.addEventListener('submit', event => {
      event.preventDefault();
      if (!conversationState.selectedModel) return;
      if (usesStoryInput() && message().value.trim() && !activity.busy) {
        workflowCommands.submitStory(conversationsCommands.currentConversation());
        return;
      }
      sendDialogue(editState.screenEditing ? 'design' : 'chat');
    });

    el('talk-propose').addEventListener('click', () => {
      const entry = conversationsCommands.currentConversation();
      if (!entry?.policyAuthoring) return sendDialogue('propose');
      void proposeFromAuthoring(work().draft ? 'open' : 'create');
    });

    el('talk-revise').addEventListener('click', () => void proposeFromAuthoring('revise'));
  }

  return {
    defaultMessageGuide,
    loadComposer,
    loadModels,
    chooseModel,
    chooseEditScope,
    modelOptions: () => {
      const { models, model, status } = modelPicker.get();
      return { models, model, status };
    },
    mount,
    openDialogue,
    openModelPicker,
    proposeFromAuthoring,
    renderComposer,
    renderContext,
    requestedPolicyDraft,
    sendDialogue,
    setEditingPlaceholder: (placeholder: string) => composerView.set({ placeholder }),
  };
}
