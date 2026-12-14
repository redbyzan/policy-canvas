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
} from './canvas-state.js';
import { designPropertyLabel } from './composer-edit.mjs';
import {
  isSuggestionKey,
  isVirtualSpace,
  suggestedComposerText,
  supportsSpaceAcceptance,
} from './composer-suggestion.js';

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
}) {
  const acceptedSuggestions = new Map();
  const allowSpaceForSuggestion = supportsSpaceAcceptance(navigator);
  let composing = false;

  function composerSuggestion() {
    if (!conversationActive() || activity.busy || policyState.reviewFrame || editState.screenEditing || ui.message.value || attachmentsCommands.attachmentDrafts.get(conversationsCommands.conversationKey())?.length) return;
    const id = dialogueTarget();
    const history = conversationsCommands.chatWork(id).history;
    if (acceptedSuggestions.get(conversationsCommands.conversationKey()) !== history.length) {
      return suggestedComposerText(navigationState.frames.get(id), history);
    }
  }

  function acceptComposerSuggestion(event) {
    if (composing) return false;
    const text = composerSuggestion();
    if (!text) return false;
    event.preventDefault();
    acceptedSuggestions.set(conversationsCommands.conversationKey(), conversationsCommands.chatWork().history.length);
    ui.message.value = text;
    ui.message.setSelectionRange(text.length, text.length);
    ui.message.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }

  function renderComposerSuggestion(suggestion) {
    const text = suggestion ?? '';
    const ending = text.lastIndexOf(' ') + 1;
    ui.message.placeholder = suggestion || conversationState.messageGuide;
    ui['composer-suggestion'].hidden = !suggestion;
    if (suggestion) ui.message.setAttribute('aria-describedby', 'suggestion-hint');
    else ui.message.removeAttribute('aria-describedby');
    ui['suggestion-text'].textContent = text.slice(0, ending);
    ui['suggestion-last-word'].textContent = text.slice(ending);
    ui['suggestion-hint'].textContent = allowSpaceForSuggestion ? '제안 입력 · 스페이스' : '제안 입력 · Tab 또는 →';
  }

  function usesStoryInput() {
    const entry = conversationsCommands.currentConversation();
    const key = conversationsCommands.conversationKey(dialogueTarget(), false);
    return !editState.screenEditing && workflowCommands.usesStoryDiscussion(entry) &&
      !attachmentsCommands.attachmentDrafts.get(key)?.length;
  }

  function renderComposer() {
    const frameId = dialogueTarget();
    const frame = navigationState.frames.get(frameId) ?? (conversationsCommands.isProjectPolicyConversation(conversationsCommands.currentConversation(frameId)) ? workspaceState.projectPolicyContext : undefined);
    areaCommands.renderAreaContext();
    const record = work(frameId);
    const chat = conversationsCommands.chatWork(frameId);
    const { draft } = record;
    const confirmed = policyCommands.approved(frameId);
    const valid = policyCommands.currentDraft(frameId);
    const reviewing = Boolean(draft && policyState.reviewFrame === frameId);
    const pending = conversationState.dialoguePending?.key === conversationsCommands.conversationKey(frameId) && conversationState.dialoguePending;
    const feedback = conversationState.dialogueFeedback.get(conversationsCommands.conversationKey(frameId));
    ui['ai-toggle'].textContent = reviewing ? '정책 검토' : 'AI 대화';
    ui['tab-ai'].textContent = editState.screenEditing ? '시안 대화' : ui['ai-toggle'].textContent;
    ui['ai-toggle'].disabled = !frame && !navigationState.selected;
    ui['conversation-tools'].hidden = Boolean(!conversationActive() || editState.screenEditing || reviewing);
    ui['new-conversation'].disabled = activity.busy || !navigationState.selected;
    const draftChat = ui['open-draft-conversation'];
    draftChat.hidden = !navigationState.selected || !areaCommands.screenEditConversations(navigationState.selected).length;
    draftChat.disabled = activity.busy;
    if (ui['conversation-tools'].hidden && ui['conversation-list'].matches(':popover-open')) ui['conversation-list'].hidePopover();
    const send = ui['talk-send'];
    const storyDiscussion = usesStoryInput();
    const action = pending ? '중지' : editState.screenEditing ? '시안 만들기' : storyDiscussion ? '스토리 의견 보내기' : '보내기';
    send.toggleAttribute('data-stop', Boolean(pending));
    send.type = pending ? 'button' : 'submit';
    send.setAttribute('aria-label', action);
    send.title = action;
    send.disabled = pending ? pending.cancelling : activity.busy || !conversationState.ready || !frame || Boolean(editState.openingAreaRequest) || (editState.screenEditing
      ? !editState.screenEditing.selected || editState.screenEditing.original || !ui.message.value.trim()
      : !ui.message.value.trim() && !attachmentsCommands.attachmentDrafts.get(conversationsCommands.conversationKey(frameId, false))?.length);
    attachmentsCommands.renderAttachments(frameId, pending);
    ui.attach.hidden = Boolean(editState.screenEditing);
    if (editState.screenEditing) {
      ui['attachment-list'].hidden = true;
      ui['attachment-notice'].hidden = true;
    }
    ui.history.toggleAttribute('data-has-draft', Boolean(ui.message.value) || (!editState.screenEditing && Boolean(attachmentsCommands.attachmentDrafts.get(conversationsCommands.conversationKey(frameId, false))?.length)));
    renderComposerSuggestion(composerSuggestion());
    areaCommands.renderScreenEdit();
    authoringCommands.renderScreenAuthoring(frameId);
    ui['ai-progress'].hidden = !pending && !feedback;
    ui['ai-progress'].toggleAttribute('data-working', Boolean(pending && !pending.cancelError));
    ui['ai-progress'].classList.toggle('error', Boolean(pending?.cancelError || (feedback && !feedback.stopped)));
    ui['ai-progress'].textContent = feedback?.message || pending?.cancelError ||
      (pending?.cancelling ? '응답을 중지하고 있습니다.' :
        pending?.intent === 'propose' ? '정책 초안을 작성하고 있습니다.' :
          pending?.intent === 'design' ? 'AI가 화면 시안을 만들고 있습니다.' : 'AI가 답변하고 있습니다.');
    conversationsCommands.renderLatestResponse();
    const workflowEntry = conversationsCommands.currentConversation(frameId);
    const workflowAllowed = Boolean(workflowEntry && frame && (workspaceState.screenAuthoring || conversationsCommands.isProjectPolicyConversation(workflowEntry)) && !editState.screenEditing && !reviewing &&
      (!workflowEntry.screenReceipt || workflowEntry.workflowPolicy || workflowEntry.canvasFileId));
    workflowCommands.renderConversationWorkflow(workflowEntry, workflowAllowed);
    renderPolicyAuthoring({ workflowEntry, frame, frameId, pending, draft, chat, reviewing });
    const recommendation = workspaceState.policies.get(chat.history.at(-1)?.recommendedPolicyId);
    ui['ai-recommendation'].hidden = Boolean(editState.screenEditing || pending) || !recommendation;
    ui['ai-recommendation-title'].textContent = recommendation?.title ?? '';
    ui['panel-ai'].toggleAttribute('data-reviewing', reviewing);
    if ((!conversationActive() || reviewing) && ui['model-picker'].matches(':popover-open')) ui['model-picker'].hidePopover();
    ui['conversation-history'].hidden = reviewing || ui['panel-ai'].hasAttribute('data-area-manual');
    ui.talk.hidden = reviewing;
    ui['ai-draft'].hidden = !reviewing;
    ui['open-ai-draft'].hidden = Boolean(editState.screenEditing || workflowCommands.conversationWorkflow(workflowEntry)) || !draft;
    ui['open-ai-draft'].disabled = activity.busy;
    ui['open-ai-draft'].textContent = confirmed ? '승인된 정책 보기' : '초안 검토';
    const inspected = reviewCommands.inspectionFor(frameId);
    const base = draft?.base ?? (record.previous ? { markdown: record.previous } : null);
    ui['ai-draft-title'].textContent = draft?.title ?? '';
    ui['ai-draft-version'].textContent = draft?.digest ? '정책 버전 ' + draft.digest.slice(0, 8) : '';
    const draftSource = inspected?.source ?? (confirmed || !valid ? draft?.source : undefined);
    const savedDraft = policyState.savedDraft;
    const justSaved = Boolean(draft && savedDraft?.frameId === frameId && savedDraft?.digest === draft.digest);
    ui['ai-draft-status'].textContent = confirmed ? '정책 승인됨' : valid ? (justSaved ? '초안 저장됨 · 승인 대기' : '정책 초안') : '화면 버전 변경';
    const reviewAuthoring = workflowEntry?.policyAuthoring;
    const reviewQuestions = draft && reviewAuthoring?.draftDigest === draft.digest ? reviewAuthoring.openQuestions ?? [] : [];
    ui['ai-draft-questions'].hidden = !reviewing || !reviewQuestions.length;
    ui['ai-draft-question-list'].replaceChildren(...reviewQuestions.map(text => Object.assign(document.createElement('li'), { textContent: text })));
    ui['ai-draft-base'].hidden = !base;
    ui['ai-draft-base-title'].textContent = base?.title ? '수정 기준 · ' + base.title : '이전 정책';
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
    ui['ai-draft-diff'].replaceChildren(changedSteps);
    for (const mode of ['changes', 'source', 'preview']) {
      ui['ai-show-' + mode].setAttribute('aria-pressed', String(mode === policyState.reviewMode));
    }
    ui['ai-draft-changes'].hidden = policyState.reviewMode !== 'changes';
    const sourceSelected = policyState.reviewMode === 'source';
    const sourceUnavailable = valid && !confirmed && !inspected;
    const failure = policyState.inspectionFailure?.frameId === frameId && policyState.inspectionFailure;
    const sourceFailed = failure?.digest === draft?.digest && failure?.revision === workspaceState.state.revision;
    ui['ai-draft-source'].hidden = !sourceSelected || sourceUnavailable;
    if (reviewing && !ui['ai-draft-source'].hidden) reviewCommands.setInlinePolicy('ai-draft-source', draftSource);
    ui['ai-source-feedback'].hidden = !reviewing || !sourceSelected || !sourceUnavailable;
    ui['ai-source-message'].textContent = sourceFailed ? failure.message
      : activity.busy ? '정책 내용을 불러오는 중입니다.' : '승인할 정책 내용을 불러오세요.';
    ui['retry-ai-source'].hidden = activity.busy;
    const canExpandSource = conversationActive() && reviewing && sourceSelected && !sourceUnavailable && draftSource;
    ui['ai-source-expand'].hidden = !canExpandSource;
    ui['ai-preview-actions'].hidden = policyState.reviewMode !== 'preview';
    const baseRule = workspaceState.policies.get(draft?.base?.id);
    const nearby = [frameId, ...conversationsCommands.chatReferences(frameId)];
    const baseScenario = baseRule?.scenarios.find(candidate => nearby.includes(candidate.frameId)) ?? baseRule?.scenarios[0];
    ui['ai-run-base'].hidden = !baseScenario || conversationLibrary;
    ui['ai-run-base'].dataset.scenario = baseScenario?.id ?? '';
    ui['ai-run-base'].dataset.frameId = baseScenario?.frameId ?? '';
    ui['ai-revise'].disabled = activity.busy || !frame;
    ui['ai-send-development-request'].hidden = !confirmed;
    ui['ai-send-development-request'].disabled = activity.busy;
    ui['ai-approve'].hidden = !valid || confirmed;
    ui['ai-approve'].disabled = activity.busy || !inspected;
    ui['ai-send-development-request'].hidden = !confirmed;
    ui['ai-send-development-request'].disabled = activity.busy;
    ui['ai-approval-hint'].hidden = !valid || confirmed || Boolean(inspected);
    ui['ai-approval-hint'].textContent = sourceFailed
      ? '정책을 다시 연 뒤 승인하세요.' : '승인하려면 정책 내용을 먼저 여세요.';
    const revisionBase = conversationsCommands.chatBase(frameId);
    ui['revision-base'].hidden = Boolean(editState.screenEditing) || !revisionBase;
    ui['revision-base-name'].textContent = revisionBase?.title ?? '';
  }

  const negativeRequest = /않|말(고|아|자)|하지|싫|취소|아니|없이|지 ?마/;
  const explicitCreate = /정책.{0,12}(만들|작성|써)/;

  function requestedPolicyDraft(text) {
    return explicitCreate.test(text) && !negativeRequest.test(text);
  }

  function renderPolicyAuthoring({ workflowEntry, frame, frameId, pending, draft, chat, reviewing }) {
    const authoring = workflowEntry?.policyAuthoring;
    const propose = ui['talk-propose'];
    const revise = ui['talk-revise'];
    const wrapper = ui['policy-authoring-actions'];
    const plain = Boolean(editState.screenEditing || pending || workflowCommands.conversationWorkflow(workflowEntry));
    if (!authoring) {
      wrapper.hidden = !!plain || chat.history.at(-1)?.draftReady !== true;
      for (const id of ['policy-authoring-area', 'policy-authoring-question', 'policy-authoring-open-questions', 'policy-authoring-hint']) ui[id].hidden = true;
      revise.hidden = true;
      propose.hidden = wrapper.hidden;
      propose.disabled = activity.busy || !conversationState.ready || !frame;
      propose.textContent = draft ? '수정 초안 작성' : '정책 초안 작성';
      propose.classList.remove('primary');
      return;
    }
    const show = Boolean(frame && !editState.screenEditing && !reviewing);
    const waiting = authoring.pending;
    const key = conversationsCommands.conversationKey(frameId);
    const failure = !conversationState.ready && conversationState.policyStartFailures.get(key);
    const questions = authoring.openQuestions ?? [];
    const lastUser = chat.history.findLast(item => item.role === 'user')?.text ?? '';
    const emphasize = !draft && chat.history.at(-1)?.role === 'assistant' && requestedPolicyDraft(lastUser);
    wrapper.hidden = !show;
    ui['policy-authoring-area'].hidden = !(show && authoring.selection?.label);
    ui['policy-authoring-area'].textContent = authoring.selection?.label ? '시안 영역 · ' + authoring.selection.label : '';
    ui['policy-authoring-question'].hidden = !(show && waiting?.question);
    ui['policy-authoring-question'].textContent = waiting?.question ? 'AI 질문 · ' + waiting.question + ' 아래 입력창에 답변해 주세요.' : '';
    ui['policy-authoring-open-questions'].hidden = !(show && questions.length);
    ui['policy-authoring-open-questions'].replaceChildren(...questions.map(text => Object.assign(document.createElement('li'), { textContent: text })));
    const hint = failure || (!conversationState.ready ? 'AI 모델 연결을 확인한 뒤 초안을 작성할 수 있습니다.' : '');
    ui['policy-authoring-hint'].hidden = !(show && hint) || Boolean(pending);
    ui['policy-authoring-hint'].textContent = hint;
    ui['policy-authoring-hint'].classList.toggle('error', Boolean(failure));
    propose.hidden = !show || Boolean(pending) || Boolean(waiting);
    propose.disabled = activity.busy || !frame;
    propose.textContent = draft ? '저장된 정책 초안 열기' : failure ? '정책 초안 다시 작성' : '정책 초안 작성';
    propose.classList.toggle('primary', emphasize || !draft);
    propose.classList.toggle('secondary', !(emphasize || !draft));
    revise.hidden = !show || Boolean(pending) || Boolean(waiting) || !draft;
    revise.disabled = activity.busy || !frame;
    revise.setAttribute('aria-label', '저장된 초안 수정');
  }

  async function ensureModelReady(frameId) {
    if (conversationState.ready) return true;
    const key = conversationsCommands.conversationKey(frameId);
    try { await loadModels(true); } catch { /* The visible hint below explains the retry. */ }
    if (conversationState.ready) {
      conversationState.policyStartFailures.delete(key);
      return true;
    }
    conversationState.policyStartFailures.set(key, 'AI 모델에 연결하지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.');
    renderComposer();
    return false;
  }

  async function proposeFromAuthoring(action) {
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
    ui['work-context'].hidden = !conversationActive() || !id;
    const title = navigationState.frames.get(id)?.title ?? '';
    ui['ai-target-name'].textContent = title;
    ui['conversation-target'].textContent = title;
    ui['conversation-target'].title = title;
    ui['selection-actions'].hidden = navigationState.selected === id || !navigationState.selected;
    ui['other-selection'].textContent = navigationState.frames.get(navigationState.selected)?.title ?? '';
    ui['add-reference'].disabled = refs.includes(navigationState.selected) || refs.length >= 5;
    ui['switch-target'].disabled = activity.busy;
    ui['reference-list'].replaceChildren(...refs.map(ref => {
      const name = navigationState.frames.get(ref).title;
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

  let availableModels = [];
  const effortLabels = new Map(Object.entries({
    none: '없음', minimal: '최소', low: '낮음', medium: '중간', high: '높음', xhigh: '매우 높음', max: '최대', ultra: '울트라',
  }));

  function modelEffortKey() { return 'policy-canvas.reasoning-effort.' + ui.model.value; }

  function renderModelLabel(label) {
    const effort = ui['model-effort'].value;
    const current = effort ? label + ' · ' + (effortLabels.get(effort) ?? effort) : label;
    ui['model-label'].textContent = current;
    ui.model.setAttribute('aria-label', '모델 선택 · ' + current);
  }

  function selectModel(option, fallback = '모델 연결 필요') {
    ui.model.value = option?.value ?? '';
    const model = availableModels.find(item => item.id === ui.model.value);
    const supported = model?.reasoningEfforts ?? [];
    const defaultEffort = model?.defaultReasoningEffort;
    const defaultLabel = defaultEffort ? '모델 기본값 · ' + (effortLabels.get(defaultEffort) ?? defaultEffort) : '모델 기본값';
    const select = ui['model-effort'];
    select.replaceChildren(new Option(defaultLabel, ''),
      ...supported.map(effort => new Option(effortLabels.get(effort) ?? effort, effort)));
    ui['model-effort-setting'].hidden = supported.length === 0;
    const saved = supported.length ? localStorage.getItem(modelEffortKey()) : null;
    select.value = supported.includes(saved) ? saved : '';
    renderModelLabel(option?.textContent ?? fallback);
    for (const button of ui['model-options'].children) {
      button.setAttribute('aria-pressed', String(button === option));
      button.autofocus = button === option;
    }
  }

  async function loadModels(refresh = false) {
    ui.refresh.disabled = true;
    try {
      const data = await request('/api/models' + (refresh ? '?refresh=1' : ''));
      const statuses = {
        ready: 'AI 연결됨', 'signed-out': 'Codex 로그인 필요', 'not-installed': 'Codex 설치 필요',
        'unsupported-account': 'ChatGPT 구독 로그인 필요', empty: '사용할 AI 모델 없음', unavailable: 'AI 연결 확인 필요',
      };
      conversationState.ready = data.status === 'ready' && data.models.length > 0;
      availableModels = conversationState.ready ? data.models : [];
      const prior = localStorage.getItem('policy-canvas.model');
      const preferred = availableModels.find(item => item.id === prior) || availableModels.find(item => item.default) || availableModels[0];
      const options = availableModels.map(model => {
        const button = document.createElement('button');
        button.type = 'button';
        button.value = model.id;
        button.textContent = model.label;
        return button;
      });
      ui['model-options'].replaceChildren(...options);
      const status = statuses[data.status] || '모델 연결 필요';
      ui['model-status'].textContent = conversationState.ready ? '' : status;
      ui['model-status'].hidden = conversationState.ready;
      selectModel(options.find(option => option.value === preferred?.id), status);
      shellCommands.renderWork();
    } finally { ui.refresh.disabled = false; }
  }

  function openDialogue() {
    if (navigationState.target || !conversationsCommands.restoreConversation()) navigationCommands.openTab('ai');
    if (!ui.talk.hidden && !allowSpaceForSuggestion && !matchMedia('(pointer: coarse)').matches) {
      ui.message.focus({ preventScroll: true });
    }
  }

  function restoreDialogueDraft(key, draft) {
    if (!draft) return '';
    if (conversationState.messageDrafts.get(key)) return draft;
    conversationState.messageDrafts.set(key, draft);
    if (conversationsCommands.conversationKey() === key) ui.message.value = draft;
    return '';
  }

  async function stopDialogue() {
    const pending = conversationState.dialoguePending;
    if (!pending || pending.cancelling || pending.key !== conversationsCommands.conversationKey()) return;
    pending.cancelling = true;
    pending.cancelError = '';
    renderComposer();
    if (!pending.requestStarted) {
      pending.cancelledBeforeRequest = true;
      return;
    }
    try {
      const { cancelled } = await request('/api/dialogue/cancel', {
        frameId: pending.frameId, dialogueId: pending.id, conversationId: pending.conversationId,
      });
      if (cancelled) return;
      pending.cancelError = '응답 중지를 확인하지 못했습니다. 다시 시도해 주세요.';
    } catch (error) {
      pending.cancelError = error.message;
    }
    if (conversationState.dialoguePending === pending) {
      pending.cancelling = false;
      renderComposer();
    }
  }

  function sendDialogue(intent, areaRequest, proposeOptions) {
    const frameId = dialogueTarget();
    const model = ui.model.value;
    const effort = ui['model-effort'].value || undefined;
    const editing = intent === 'design';
    const editor = editing ? editState.screenEditing?.editor : undefined;
    const composingMessage = intent !== 'propose' || Boolean(proposeOptions?.includeMessage && ui.message.value.trim());
    const key = conversationsCommands.conversationKey(frameId, editing);
    const current = () => conversationsCommands.conversationKey() === key && conversationActive();
    const draft = areaRequest?.text ?? (composingMessage ? ui.message.value : '');
    const text = draft.trim();
    const area = areaRequest?.area ?? areaCommands.areaForDialogue(frameId);
    const { htmlContext: areaContext, ...anchor } = area ?? {};
    const screenSelection = area && anchor;
    const conversationId = editing ? undefined : conversationsCommands.currentConversation(frameId)?.id;
    const files = intent === 'chat' && !areaRequest ? attachmentsCommands.attachmentDrafts.get(key) ?? [] : [];
    if (activity.busy || editState.openingAreaRequest || !conversationState.ready || !frameId || (composingMessage && !text && !files.length) ||
        (editing && (!editState.screenEditing?.selected || frameId !== editor?.frameId))) return;
    const authoringEntry = editing ? undefined : conversationsCommands.currentConversation(frameId);
    const startDigest = work(frameId).draft?.digest;
    const dialogueId = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
    const pending = conversationState.dialoguePending = { id: dialogueId, key, frameId, conversationId, intent, text, area,
      createdAt: new Date().toISOString(), cancelling: false, attachments: files };
    conversationState.dialogueFeedback.delete(key);
    if (!editing) attachmentsCommands.attachmentNotices.delete(key);
    if (composingMessage) {
      if (areaRequest) areaCommands.areaDrafts.delete(areaCommands.areaDraftKey(areaRequest.area));
      else {
        conversationState.messageDrafts.delete(key);
        ui.message.value = '';
      }
      conversationState.unreadResponses.delete(key);
      conversationsCommands.historyPositions.set(key, null);
      conversationsCommands.renderHistory();
      if (areaRequest && current()) ui.history.focus({ preventScroll: true });
    } else conversationsCommands.saveHistoryPosition();
    let savedDraft = false;
    void shellCommands.perform('', async () => {
      conversationsCommands.restoreHistoryPosition();
      try {
        const attachments = files.length ? await Promise.all(files.map(attachmentsCommands.encodeAttachment)) : undefined;
        if (editing) await areaCommands.stageDirectEdit();
        let result = { cancelled: true };
        if (!pending.cancelledBeforeRequest) {
          pending.requestStarted = true;
          const context = editor ? { artifact: editor.artifact, component: editor.component, designRevision: editor.designRevision } :
            { attachments, references: conversationsCommands.chatReferences(frameId), basePolicyId: conversationsCommands.chatBase(frameId)?.id ?? null };
          const htmlContext = editing && areaContext
            ? { ...areaContext, ...editState.screenEditing?.metrics }
            : undefined;
          result = await request('/api/dialogue', { dialogueId, text, intent, model, effort, frameId, conversationId,
            screenSelection, htmlContext, ...(proposeOptions?.draftAction && { draftAction: proposeOptions.draftAction, draftDigest: proposeOptions.draftDigest }), ...(editing && { view: area?.view, areaMode: editState.screenEditing?.areaMode }), ...context });
        }
        if (current()) conversationsCommands.saveHistoryPosition();
        if (result.cancelled) {
          const unrestoredText = restoreDialogueDraft(key, draft);
          conversationState.dialogueFeedback.set(key, { message: '응답을 중지했습니다.', stopped: true, unrestoredText });
          return;
        }
        const edit = editing && current() ? editState.screenEditing : undefined;
        const previousPatch = edit && areaCommands.areaPatch(edit);
        workspaceState.state = result;
        if (edit) {
          edit.original = false;
          const nextPatch = areaCommands.areaPatch(edit);
          if (edit.selection?.htmlContext && !areaCommands.sameAreaPatch(previousPatch, nextPatch)) {
            if (areaCommands.screenEditWork(edit.editor)?.history.at(-1)?.previewResult === 'changed') edit.newPreview = nextPatch;
            areaCommands.recordAreaStep(edit, previousPatch);
          }
        }
        if (files.length) {
          attachmentsCommands.attachmentDrafts.delete(key);
          for (const { preview } of files) if (preview) URL.revokeObjectURL(preview);
        }
        if (composingMessage && conversationsCommands.historyPositions.get(key) != null) conversationState.unreadResponses.add(key);
        savedDraft = Boolean(authoringEntry?.policyAuthoring && !editing && work(frameId).draft?.digest && work(frameId).draft.digest !== startDigest);
        if (!savedDraft && dialogueTarget() === frameId && intent === 'propose' && work(frameId).draft) {
          policyState.editingFrame = undefined;
          policyState.reviewMode = 'changes';
        }
      } catch (error) {
        if (current()) conversationsCommands.saveHistoryPosition();
        const unrestoredText = restoreDialogueDraft(key, draft);
        conversationState.dialogueFeedback.set(key, { message: error.message, unrestoredText });
      } finally {
        conversationState.dialoguePending = undefined;
        if (current()) {
          conversationsCommands.renderHistory();
          conversationsCommands.restoreHistoryPosition();
        }
      }
    }).then(() => {
      // Review opens only after the shell is idle and only for the conversation that asked for the draft.
      if (savedDraft && !activity.busy && current() && conversationState.activeConversationId === authoringEntry.id && dialogueTarget() === frameId) {
        reviewCommands.openSavedDraftReview(frameId);
      }
    });
  }

  function loadComposer() {
    ui.message.value = conversationState.messageDrafts.get(conversationsCommands.conversationKey()) ?? '';
    conversationState.messageGuide = editState.screenEditing ? (editState.screenEditing.editor.property === 'html-area' ? '선택한 영역에서 바꿀 내용을 적어 주세요.'
      : designPropertyLabel(editState.screenEditing.editor.property) + ' 변경을 설명해 주세요.') :
      conversationsCommands.isProjectPolicyConversation(conversationsCommands.currentConversation()) ? '정할 정책이나 다음 작업을 AI에게 설명해 주세요.' : defaultMessageGuide;
  }

  function mount() {
    ui.refresh.addEventListener('click', () => loadModels(true).catch(error => notice(error.message, true)));

    ui['model-effort'].addEventListener('change', () => {
      const model = availableModels.find(item => item.id === ui.model.value);
      if (!model) return;
      const effort = ui['model-effort'].value;
      if (effort) localStorage.setItem(modelEffortKey(), effort);
      else localStorage.removeItem(modelEffortKey());
      renderModelLabel(model.label);
    });

    ui['model-options'].addEventListener('click', event => {
      const option = event.target.closest('button');
      if (!option) return;
      selectModel(option);
      localStorage.setItem('policy-canvas.model', option.value);
      if (!ui['model-effort-setting'].hidden) {
        ui['model-effort'].focus({ preventScroll: true });
        return;
      }
      ui['model-picker'].hidePopover();
      ui.model.focus({ preventScroll: true });
    });

    ui['model-options'].addEventListener('keydown', event => {
      const option = event.target.closest('button');
      if (!option) return;
      const next = ({
        ArrowDown: option.nextElementSibling ?? ui['model-options'].firstElementChild,
        ArrowUp: option.previousElementSibling ?? ui['model-options'].lastElementChild,
        Home: ui['model-options'].firstElementChild,
        End: ui['model-options'].lastElementChild,
      })[event.key];
      if (!next) return;
      event.preventDefault();
      next.focus();
    });

    ui.message.addEventListener('input', () => {
      const entry = conversationsCommands.currentConversation();
      if (ui.message.value.trim() && workflowCommands.conversationWorkflow(entry)) workflowCommands.workflowPanels.set(entry.id, false);
      conversationState.messageDrafts.set(conversationsCommands.conversationKey(), ui.message.value);
      renderComposer();
    });

    ui.message.addEventListener('compositionstart', () => { composing = true; });

    ui.message.addEventListener('compositionend', () => { composing = false; });

    ui.message.addEventListener('blur', () => { composing = false; });

    ui.message.addEventListener('beforeinput', event => {
      if (isVirtualSpace(event, allowSpaceForSuggestion)) acceptComposerSuggestion(event);
    });

    ui.message.addEventListener('keydown', event => {
      if (isSuggestionKey(event, allowSpaceForSuggestion) && acceptComposerSuggestion(event)) return;
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
      if (matchMedia('(pointer: coarse)').matches) return;
      event.preventDefault();
      if (!conversationState.dialoguePending && !ui['talk-send'].disabled) ui.talk.requestSubmit(ui['talk-send']);
    });

    ui['ai-toggle'].addEventListener('click', () => {
      if (ui['ai-toggle'].getAttribute('aria-expanded') !== 'true') return openDialogue();
      if (document.body.hasAttribute('data-compact')) navigationCommands.setProperties(false);
      else navigationCommands.openTab('screen', false);
    });

    ui['open-draft-conversation'].addEventListener('click', () => areaCommands.openScreenEditConversation());

    ui['add-reference'].addEventListener('click', () => {
      const id = policyTarget();
      const refs = conversationsCommands.chatReferences(id);
      if (!navigationState.selected || navigationState.selected === id || refs.includes(navigationState.selected) || refs.length >= 5) return;
      policyState.referenceFrames.set(conversationsCommands.conversationKey(id, false), [...refs, navigationState.selected]);
      shellCommands.renderWork();
    });

    ui['switch-target'].addEventListener('click', () => {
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
      ui['policy-search'].value = '';
      loadComposer();
      navigationCommands.openTab(navigationState.tab);
    });

    ui.talk.addEventListener('submit', event => {
      event.preventDefault();
      if (usesStoryInput() && ui.message.value.trim() && !activity.busy) {
        workflowCommands.submitStory(conversationsCommands.currentConversation());
        return;
      }
      sendDialogue(editState.screenEditing ? 'design' : 'chat');
    });

    ui['talk-send'].addEventListener('click', () => {
      if (conversationState.dialoguePending) void stopDialogue();
    });

    ui['talk-propose'].addEventListener('click', () => {
      const entry = conversationsCommands.currentConversation();
      if (!entry?.policyAuthoring) return sendDialogue('propose');
      void proposeFromAuthoring(work().draft ? 'open' : 'create');
    });

    ui['talk-revise'].addEventListener('click', () => void proposeFromAuthoring('revise'));
  }

  return {
    defaultMessageGuide,
    loadComposer,
    loadModels,
    mount,
    openDialogue,
    proposeFromAuthoring,
    renderComposer,
    renderContext,
    requestedPolicyDraft,
    sendDialogue,
  };
}
