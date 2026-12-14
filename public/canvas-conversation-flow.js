import {
  boardAction,
  canvasHistory,
  conversationActive,
  conversationLibrary,
  copyText,
  dialogueTarget,
  notice,
  projectUrl,
  request,
  reviewTimeFormat,
  ui,
  work,
  workspace,
} from './canvas-context.js';
import {
  conversationLocation as buildConversationLocation,
  conversationEntries,
  conversationHistoryUrl,
  conversationTitle,
  renderConversationLibraryList,
  renderConversationPopover,
} from './canvas-conversations.js';
import {
  activity,
  conversationState,
  editState,
  navigationState,
  policyState,
  workspaceState,
} from './canvas-state.js';

export function createConversations({
  areaCommands,
  attachmentsCommands,
  composerCommands,
  navigationCommands,
  policyCommands,
  shellCommands,
  startupCommands,
  workflowCommands,
}) {
  let chatScrollFrame;
  const historyPositions = new Map();
  const messageTimeFormat = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' });
  let libraryLoaded = false;

  function currentConversation(id = dialogueTarget()) {
    const conversation = workspaceState.state.conversations?.[conversationState.activeConversationId];
    return conversation?.frameId === id ? conversation : undefined;
  }

  function chatWork(id = dialogueTarget()) { return currentConversation(id) ?? work(id); }

  function chatReferences(id) {
    return (policyState.referenceFrames.get(conversationKey(id, false)) ?? currentConversation(id)?.references ?? []).filter(item => navigationState.frames.has(item));
  }

  function chatBase(id) {
    const key = conversationKey(id, false);
    if (policyState.revisionBases.has(key)) return policyState.revisionBases.get(key);
    const policyId = currentConversation(id)?.basePolicyId;
    return policyId === 'workspace:approved' ? policyCommands.activePolicy(id) : policyCommands.framePolicies(id).find(policy => policy.id === policyId);
  }

  function conversationKey(id = dialogueTarget(), editing = Boolean(editState.screenEditing)) {
    return editing ? 'screen-edit:' + (editState.screenEditing?.editor.designRevision ?? id) : currentConversation(id)?.id ?? id;
  }

  function renderConversationList() {
    const active = currentConversation()?.id ?? 'screen:' + dialogueTarget();
    renderConversationPopover({
      empty: ui['conversation-list-empty'], items: ui['conversation-list-items'],
    }, conversationEntries(workspaceState.state, navigationState.frames), {
      active, busy: activity.busy, dateTitle: reviewTimeFormat,
      selectConversation: id => {
        activateConversation(id, true);
        ui['conversation-list'].hidePopover();
        ui.message.focus({ preventScroll: true });
      },
    });
  }

  function conversationLocation(entry, path = '/conversations') {
    return buildConversationLocation(entry, { path, projectPolicyId: workspaceState.projectPolicyContext?.id, resumeFrames: workspaceState.conversationResumeFrames, projectUrl });
  }

  function isProjectPolicyConversation(entry) { return Boolean(entry && entry.frameId === workspaceState.projectPolicyContext?.id); }

  function renderConversationLibrary() {
    if (!conversationLibrary || !libraryLoaded) return;
    renderConversationLibraryList({
      items: ui['conversation-library-items'], filter: ui['conversation-library-filter'], status: ui['conversation-library-status'],
      create: ui['conversation-library-new'], retry: ui['conversation-library-retry'],
      emptyTitle: ui['conversation-library-empty-title'], emptyCopy: ui['conversation-library-empty-copy'],
    }, conversationEntries(workspaceState.state, navigationState.frames), {
      frames: navigationState.frames, busy: activity.busy, active: workspace.hasAttribute('data-library-detail') ? conversationState.activeConversationId : undefined,
      dateTitle: reviewTimeFormat, locationFor: conversationLocation,
      selectConversation: id => {
        if (activateConversation(id, true)) ui['conversation-library-detail-title'].focus({ preventScroll: true });
      },
    });
  }

  function renderConversationLibraryDetail() {
    if (!conversationLibrary || !workspace.hasAttribute('data-library-detail')) return;
    const entry = conversationEntries(workspaceState.state, navigationState.frames).find(item => item.id === conversationState.activeConversationId);
    if (!entry) return;
    const frame = navigationState.frames.get(entry.screenReceipt?.id) ?? navigationState.frames.get(entry.frameId) ?? navigationState.frames.get(workspaceState.conversationResumeFrames[entry.id]);
    ui['conversation-library-detail-title'].textContent = conversationTitle(entry);
    ui['conversation-library-detail-frame'].textContent = frame?.title ?? (isProjectPolicyConversation(entry) ? '화면을 연결하기 전' :
      entry.frameTitle + (workspaceState.state.deletedScreens?.[entry.frameId] ? ' · 삭제된 화면' : ' · 작업 화면 연결 없음'));
    ui['conversation-library-open-canvas'].href = isProjectPolicyConversation(entry) && entry.screenReceipt ?
      workflowCommands.workflowDraftLink(entry.screenReceipt.id) : conversationLocation(entry, '/');
    ui['conversation-library-open-canvas'].hidden = !frame;
  }

  function activateConversation(id, remember = false) {
    const entry = conversationEntries(workspaceState.state, navigationState.frames).find(item => item.id === id);
    if (!entry) return false;
    if (isProjectPolicyConversation(entry) && !conversationLibrary) {
      location.assign(conversationLocation(entry));
      return true;
    }
    if (conversationActive()) saveHistoryPosition();
    if (editState.screenEditing) areaCommands.exitScreenEdit(true, false);
    navigationState.target = entry.frameId;
    conversationState.activeConversationId = entry.id;
    conversationState.dialogueArea = undefined;
    editState.selectedArea = undefined;
    editState.areaComposerOpen = false;
    boardAction('workspace:area-clear');
    policyState.reviewFrame = undefined;
    const displayFrame = workspaceState.conversationResumeFrames[entry.id] ?? navigationState.target;
    if (navigationState.frames.has(displayFrame) && navigationState.selected !== displayFrame) {
      navigationCommands.select(displayFrame);
      boardAction('workspace:show-screen', { id: displayFrame });
    }
    if (remember) rememberConversation(entry.id, displayFrame);
    composerCommands.loadComposer();
    navigationCommands.openTab('ai');
    if (conversationLibrary) {
      workspace.setAttribute('data-library-detail', '');
      ui['conversation-library-empty'].hidden = true;
      renderConversationLibraryDetail();
      renderConversationLibrary();
    }
    return true;
  }

  function rememberConversation(id, frameId) {
    const projectScoped = frameId === workspaceState.projectPolicyContext?.id;
    try { if (navigationState.lastConversationKey && !projectScoped) localStorage.setItem(navigationState.lastConversationKey, id); } catch { /* The current conversation remains usable. */ }
    const url = conversationHistoryUrl(canvasHistory.currentUrl().href, id, frameId, workspaceState.projectPolicyContext?.id);
    if (conversationLibrary && !workspace.hasAttribute('data-library-detail')) {
      canvasHistory.push(url, { fromConversationList: true });
      return;
    }
    canvasHistory.replace(url);
  }

  function restoreConversation() {
    const requested = canvasHistory.search();
    if (requested.has('conversation')) return activateConversation(requested.get('conversation'));
    if (requested.has('screen') || !navigationState.lastConversationKey) return false;
    try { return activateConversation(localStorage.getItem(navigationState.lastConversationKey)); } catch { return false; }
  }

  function showConversationList() {
    if (conversationActive()) saveHistoryPosition();
    workspace.removeAttribute('data-library-detail');
    ui['conversation-library-empty'].hidden = false;
    renderConversationLibrary();
    ui['conversation-library-title'].focus({ preventScroll: true });
  }

  function historyAtEnd(distance = 44) {
    return ui.history.scrollHeight - ui.history.clientHeight - ui.history.scrollTop < distance;
  }

  function captureChatScroll() {
    if (historyAtEnd(2)) return { key: conversationKey(), end: true };
    const top = ui.history.getBoundingClientRect().top;
    const message = [...ui.transcript.children].find(item => item.getBoundingClientRect().bottom > top);
    if (message) return { key: conversationKey(), message, offset: message.getBoundingClientRect().top - top };
  }

  function restoreChatScroll(position) {
    if (!position) return;
    cancelAnimationFrame(chatScrollFrame);
    chatScrollFrame = requestAnimationFrame(() => {
      if (!conversationActive() || !ui.history.clientHeight || conversationKey() !== position.key) return;
      if (position.end) ui.history.scrollTop = ui.history.scrollHeight;
      else if (position.message.isConnected) {
        const offset = position.message.getBoundingClientRect().top - ui.history.getBoundingClientRect().top;
        ui.history.scrollTop += offset - position.offset;
      }
      renderLatestResponse();
    });
  }

  function saveHistoryPosition() {
    if (!dialogueTarget() || !ui.history.clientHeight) return;
    historyPositions.set(conversationKey(), historyAtEnd() ? null : ui.history.scrollTop);
  }

  function restoreHistoryPosition() {
    const key = conversationKey();
    requestAnimationFrame(() => {
      if (conversationKey() !== key || !conversationActive()) return;
      ui.history.scrollTop = historyPositions.get(key) ?? ui.history.scrollHeight;
      renderLatestResponse();
    });
  }

  function messageCopyButton(value) {
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'message-copy';
    copy.setAttribute('aria-label', '메시지 복사');
    copy.title = '메시지 복사';
    let reset;
    copy.addEventListener('click', async () => {
      try {
        await copyText(value, copy);
        copy.setAttribute('data-copied', '');
        ui['message-copy-status'].textContent = '메시지를 복사했습니다.';
        clearTimeout(reset);
        reset = setTimeout(() => {
          copy.removeAttribute('data-copied');
          ui['message-copy-status'].textContent = '';
        }, 2000);
      } catch {
        notice('메시지를 복사하지 못했습니다.', true);
      }
    });
    return copy;
  }

  function messageActions(item) {
    const copy = item.text && !item.pending ? messageCopyButton(item.text) : undefined;
    const date = typeof item.createdAt === 'string' ? new Date(item.createdAt) : undefined;
    const actions = document.createElement('footer');
    actions.className = 'message-actions';
    if (copy) actions.append(copy);
    if (date && Number.isFinite(date.getTime())) {
      const time = document.createElement('time');
      time.dateTime = date.toISOString();
      time.textContent = messageTimeFormat.format(date);
      actions.append(time);
    }
    return actions.childElementCount ? actions : undefined;
  }

  function renderHistory() {
    const id = dialogueTarget();
    const history = editState.screenEditing ? areaCommands.screenEditWork()?.history ?? [] : chatWork(id).history;
    const pending = conversationState.dialoguePending?.key === conversationKey(id) && conversationState.dialoguePending.intent !== 'propose' ? conversationState.dialoguePending : undefined;
    const feedback = conversationState.dialogueFeedback.get(conversationKey(id));
    const messages = [...history];
    if (feedback?.unrestoredText) messages.push({ role: 'user', text: feedback.unrestoredText, feedback: feedback.stopped ? '응답 중지됨' : '응답 확인 실패' });
    if (pending) messages.push({ role: 'user', text: pending.text, attachments: pending.attachments,
      createdAt: pending.createdAt, pending: true });
    if (!messages.length) {
      const intro = document.createElement('p');
      intro.className = 'intro';
      intro.textContent = '캔버스에서 영역을 선택하면 바로 요청을 작성할 수 있습니다.';
      ui.transcript.replaceChildren(...(!editState.screenEditing && id === workspaceState.areaInspectionFrame ? [intro] : []));
      return;
    }
    ui.transcript.replaceChildren(...messages.map(item => {
      const message = document.createElement('article');
      message.dataset.role = item.role;
      message.toggleAttribute('data-pending', Boolean(item.pending));
      if (item.role === 'user') message.setAttribute('aria-label', '보낸 메시지');
      const body = document.createElement('div');
      body.className = 'message-body';
      if (item.role !== 'assistant' && item.feedback) {
        const label = document.createElement('b');
        label.textContent = item.feedback;
        body.append(label);
      }
      if (item.attachments?.length) {
        const list = document.createElement('ul');
        list.className = 'attachment-list sent-attachments';
        list.setAttribute('aria-label', '보낸 첨부 파일');
        list.append(...item.attachments.map(entry => attachmentsCommands.attachmentChip(entry, id)));
        body.append(list);
      }
      if (item.text) {
        const content = document.createElement('p');
        content.textContent = item.text;
        body.append(content);
      }
      if (item.role === 'assistant' && item.policyRequest) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'secondary policy-request-link';
        button.textContent = '이 화면의 정책 열기';
        button.addEventListener('click', () => policyCommands.openRequestedPolicy(item.policyRequest));
        body.append(button);
      }
      message.append(body);
      const actions = messageActions(item);
      if (actions) message.append(actions);
      return message;
    }));
  }

  function renderLatestResponse() {
    const unread = conversationState.unreadResponses.has(conversationKey());
    const button = ui['latest-response'];
    button.hidden = !unread && (!ui.history.clientHeight || historyAtEnd(2));
    const label = unread ? '최신 응답 보기' : '최신 메시지';
    if (button.textContent !== label) button.textContent = label;
  }

  function mount() {
    ui['conversation-list'].addEventListener('toggle', event => {
      if (event.newState === 'open') renderConversationList();
    });

    ui['new-conversation'].addEventListener('click', () => {
      if (!navigationState.selected) return;
      void shellCommands.perform('', async () => {
        const result = await request('/api/conversations', { frameId: navigationState.selected });
        workspaceState.state = result.state;
        activateConversation(result.conversationId, true);
        ui.message.focus({ preventScroll: true });
      });
    });

    ui['conversation-library-filter'].addEventListener('input', renderConversationLibrary);

    ui['conversation-library-retry'].addEventListener('click', () => startupCommands.start());

    ui['conversation-library-back'].addEventListener('click', () => {
      if (canvasHistory.fromConversationList()) {
        canvasHistory.back();
        return;
      }
      const url = canvasHistory.currentUrl();
      url.searchParams.delete('conversation');
      url.searchParams.delete('panel');
      canvasHistory.replaceClean(url);
      showConversationList();
    });

    ui['conversation-library-return-chat'].addEventListener('click', () => {
      navigationCommands.openTab('ai');
      ui['conversation-library-detail-title'].focus({ preventScroll: true });
    });

    if (conversationLibrary) window.addEventListener('popstate', () => {
      const id = canvasHistory.requestedConversation();
      if (!id || !activateConversation(id)) showConversationList();
      else ui['conversation-library-detail-title'].focus({ preventScroll: true });
    });

    ui['conversation-library-new'].addEventListener('click', () => {
      const select = ui['conversation-library-new-frame'];
      select.replaceChildren(...Array.from(navigationState.frames.values(), frame => new Option(frame.title, frame.id)));
      if (navigationState.frames.has(navigationState.selected)) select.value = navigationState.selected;
      ui['conversation-library-new-error'].hidden = true;
      ui['conversation-library-new-dialog'].showModal();
      select.focus();
    });

    ui['conversation-library-cancel'].addEventListener('click', () => ui['conversation-library-new-dialog'].close());

    ui['conversation-library-new-form'].addEventListener('submit', event => {
      event.preventDefault();
      const frameId = ui['conversation-library-new-frame'].value;
      if (activity.busy || !navigationState.frames.has(frameId)) return;
      const submit = ui['conversation-library-create'];
      const error = ui['conversation-library-new-error'];
      submit.disabled = true;
      error.hidden = true;
      void shellCommands.perform('', async () => {
        try {
          const result = await request('/api/conversations', { frameId });
          workspaceState.state = result.state;
          ui['conversation-library-new-dialog'].close();
          if (activateConversation(result.conversationId, true)) ui['conversation-library-detail-title'].focus({ preventScroll: true });
        } catch (failure) {
          error.textContent = failure.message;
          error.hidden = false;
        } finally { submit.disabled = false; }
      });
    });

    ui.history.addEventListener('scroll', () => {
      if (historyAtEnd(2)) conversationState.unreadResponses.delete(conversationKey());
      renderLatestResponse();
    }, { passive: true });

    ui['latest-response'].addEventListener('click', () => {
      const id = conversationKey();
      conversationState.unreadResponses.delete(id);
      historyPositions.set(id, null);
      ui.history.focus({ preventScroll: true });
      restoreHistoryPosition();
      renderLatestResponse();
    });
  }

  function openLibrary(snapshot, requestedScreen) {
    workspaceState.conversationResumeFrames = snapshot.conversationResumeFrames ?? {};
    navigationState.frames.clear();
    for (const frame of snapshot.conversationFrames ?? []) navigationState.frames.set(frame.id, frame);
    libraryLoaded = true;
    ui['conversation-library-project'].textContent = snapshot.projects?.find(item => item.id === snapshot.activeProject)?.name ?? workspaceState.project?.name ?? '';
    const params = canvasHistory.search();
    const preferredScreen = requestedScreen ?? params.get('screen');
    if (workspace.hasAttribute('data-library-detail')) {
      renderConversationLibraryDetail();
      shellCommands.renderWork();
    } else {
      if (navigationState.frames.has(preferredScreen)) navigationState.selected = preferredScreen;
      const id = params.get('conversation');
      if (id && !activateConversation(id)) notice('이 프로젝트에서 해당 대화를 찾지 못했습니다.', true);
    }
    renderConversationLibrary();
  }

  return {
    activateConversation,
    captureChatScroll,
    chatBase,
    chatReferences,
    chatWork,
    conversationKey,
    conversationLocation,
    currentConversation,
    resetHistoryPosition: key => historyPositions.set(key, null),
    hasHistoryPosition: key => historyPositions.get(key) != null,
    isProjectPolicyConversation,
    mount,
    rememberConversation,
    renderConversationLibrary,
    renderConversationLibraryDetail,
    renderConversationList,
    renderHistory,
    renderLatestResponse,
    restoreChatScroll,
    restoreConversation,
    restoreHistoryPosition,
    saveHistoryPosition,
    openLibrary,
  };
}
