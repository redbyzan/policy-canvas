import { canvasHistory } from './canvas-context.js';
import {
  boardAction,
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
  webCommands,
  workflowCommands,
}) {
  let chatScrollFrame;
  const historyPositions = new Map();
  const messageTimeFormat = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' });
  const conversationTimeFormat = new Intl.DateTimeFormat('ko-KR', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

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

  function conversationEntries() {
    const legacy = Object.entries(workspaceState.state.screens)
      .filter(([, item]) => item.history.length || item.screenProposal || item.screenReceipt)
      .map(([frameId, item]) => ({ ...item, id: 'screen:' + frameId, frameId,
        frameTitle: navigationState.frames.get(frameId)?.title ?? workspaceState.state.deletedScreens?.[frameId]?.title ?? frameId,
        updatedAt: item.history.at(-1)?.createdAt ?? '' }));
    return [...Object.values(workspaceState.state.conversations ?? {}), ...legacy, ...areaCommands.screenEditConversations()]
      .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
  }

  function conversationTitle(entry) {
    const first = entry.history.find(item => item.role === 'user');
    const title = (entry.workflowPolicy?.title || first?.text || first?.attachments?.[0]?.name ||
      workspaceState.state.canvasFiles?.[entry.canvasFileId]?.name || '새 대화').replace(/\s+/g, ' ').trim().slice(0, 64) || '새 대화';
    return entry.designRevision ? '시안 대화 · ' + entry.areaLabel + ' · ' + title : title;
  }

  function conversationProgress(entry) {
    if (entry.prototypeReceipt || entry.prototypeVerification || entry.prototypeVerifications?.length) return workflowCommands.workflowPrototypeStatus(entry);
    if (entry.prototypeProposal) return '실행 프로토타입 등록 전';
    if (entry.screenReceipt) return '화면 등록';
    if (entry.screenProposal) return '화면 시안';
    if (entry.workflowPolicy) return '정책 초안';
    return '';
  }

  function renderConversationList() {
    const entries = conversationEntries();
    const active = editState.screenEditing ? conversationKey() : currentConversation()?.id ?? 'screen:' + dialogueTarget();
    ui['conversation-list-empty'].hidden = entries.length > 0;
    ui['conversation-list-items'].replaceChildren(...entries.map(entry => {
      const button = document.createElement('button');
      button.type = 'button';
      button.disabled = activity.busy;
      button.dataset.conversationId = entry.id;
      button.setAttribute('aria-current', String(entry.id === active));
      const title = document.createElement('strong');
      title.textContent = conversationTitle(entry);
      const detail = document.createElement('small');
      detail.textContent = navigationState.frames.get(entry.frameId)?.title ?? entry.frameTitle +
        (workspaceState.state.deletedScreens?.[entry.frameId] ? ' · 삭제된 화면' : ' · 연결할 화면 없음');
      const progress = conversationProgress(entry);
      if (progress) detail.textContent += ' · ' + progress;
      if (entry.updatedAt) {
        const date = new Date(entry.updatedAt);
        if (Number.isFinite(date.getTime())) detail.textContent += ' · ' + date.toLocaleString('ko-KR', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      }
      button.append(title, detail);
      button.addEventListener('click', () => {
        activateConversation(entry.id, true);
        if (ui['conversation-list'].matches(':popover-open')) ui['conversation-list'].hidePopover();
        if (!entry.designRevision) ui.message.focus({ preventScroll: true });
      });
      return button;
    }));
  }

  function conversationLocation(entry, path = '/conversations') {
    const params = new URLSearchParams({ conversation: entry.id, panel: 'ai' });
    if (!isProjectPolicyConversation(entry)) params.set('screen', workspaceState.conversationResumeFrames[entry.id] ?? entry.frameId);
    return projectUrl((entry.designRevision ? '/' : path) + '?' + params);
  }

  function isProjectPolicyConversation(entry) { return Boolean(entry && entry.frameId === workspaceState.projectPolicyContext?.id); }

  function renderConversationLibrary() {
    if (!conversationLibrary || !navigationState.libraryLoaded) return;
    const entries = conversationEntries();
    const query = ui['conversation-library-filter'].value.trim().toLocaleLowerCase('ko');
    const list = ui['conversation-library-items'];
    const focusId = list.contains(document.activeElement) ? document.activeElement.dataset.conversationId : undefined;
    const filtered = entries.filter(entry => !query || [conversationTitle(entry), navigationState.frames.get(entry.frameId)?.title ?? entry.frameTitle,
      conversationProgress(entry), ...entry.history.map(message => message.text)].some(text => text?.toLocaleLowerCase('ko').includes(query)));
    const statusText = filtered.length ? '대화 ' + filtered.length.toLocaleString('ko-KR') + '개' :
      query ? '검색 조건에 맞는 대화가 없습니다.' : '이 프로젝트에 저장된 대화가 없습니다.';
    if (ui['conversation-library-status'].textContent !== statusText) ui['conversation-library-status'].textContent = statusText;
    ui['conversation-library-filter'].disabled = !entries.length;
    ui['conversation-library-new'].disabled = activity.busy || !navigationState.frames.size;
    ui['conversation-library-retry'].hidden = true;
    const items = filtered.map(entry => {
      const row = document.createElement('li');
      const link = document.createElement('a');
      link.href = conversationLocation(entry);
      link.dataset.conversationId = entry.id;
      if (entry.id === conversationState.activeConversationId && workspace.hasAttribute('data-library-detail')) link.setAttribute('aria-current', 'page');
      const heading = document.createElement('div');
      heading.className = 'conversation-row-heading';
      const title = document.createElement('strong');
      title.textContent = conversationTitle(entry);
      heading.append(title);
      const date = new Date(entry.updatedAt);
      if (Number.isFinite(date.getTime())) {
        const time = document.createElement('time');
        time.dateTime = date.toISOString();
        time.textContent = conversationTimeFormat.format(date);
        time.title = reviewTimeFormat.format(date);
        heading.append(time);
      }
      link.append(heading);
      link.addEventListener('click', event => {
        if (entry.designRevision || event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
        event.preventDefault();
        if (activateConversation(entry.id, true)) ui['conversation-library-detail-title'].focus({ preventScroll: true });
      });
      row.append(link);
      return row;
    });
    list.replaceChildren(...items);
    if (focusId) Array.from(list.querySelectorAll('a')).find(link => link.dataset.conversationId === focusId)?.focus({ preventScroll: true });
    ui['conversation-library-empty-title'].textContent = entries.length ? '대화를 선택하세요' : '첫 대화를 시작하세요';
    ui['conversation-library-empty-copy'].textContent = entries.length ? '진행 중인 정책, 화면, 프로토타입을 이어서 확인할 수 있습니다.' :
      '작업 기준 화면을 고르면 같은 프로젝트에서 대화를 시작합니다.';
  }

  function renderConversationLibraryDetail() {
    if (!conversationLibrary || !workspace.hasAttribute('data-library-detail')) return;
    const entry = conversationEntries().find(item => item.id === conversationState.activeConversationId);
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
    const entry = conversationEntries().find(item => item.id === id);
    if (!entry) return false;
    if (entry.designRevision) {
      if (conversationLibrary) {
        location.assign(conversationLocation(entry));
        return true;
      }
      return areaCommands.openScreenEditConversation(entry.frameId, entry.designRevision);
    }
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
    const url = canvasHistory.currentUrl();
    url.searchParams.set('conversation', id);
    if (projectScoped) url.searchParams.delete('screen');
    else url.searchParams.set('screen', frameId);
    url.searchParams.set('panel', 'ai');
    url.searchParams.delete('draft');
    url.searchParams.delete('policy-request');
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
    const authoring = currentConversation(id)?.policyAuthoring;
    const lastRequest = history.findLast(item => item.role === 'user')?.text ?? '';
    const inlineDraftAction = !editState.screenEditing && authoring && !authoring.pending && !work(id).draft &&
      !conversationState.dialoguePending && composerCommands.requestedPolicyDraft(lastRequest);
    const latest = history.at(-1);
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
      if (item.role === 'assistant' && item.sources?.length) {
        const heading = document.createElement('small');
        heading.className = 'message-sources-heading';
        heading.textContent = '답변 근거';
        const sources = document.createElement('ul');
        sources.className = 'message-sources';
        sources.setAttribute('aria-label', '답변에 사용한 근거');
        sources.append(...item.sources.map(source => {
          const entry = document.createElement('li');
          entry.textContent = source.kind === 'web' ? '웹 화면 · ' + source.label : source.label + ' · 버전 ' + source.version;
          if (source.kind === 'web' && (source.web || source.preview) && !editState.screenEditing) {
            entry.className = 'web-source';
            entry.replaceChildren(...webCommands.webEvidence(source, id));
          }
          return entry;
        }));
        body.append(heading, sources);
      }
      if (item.role === 'assistant' && item.policyRequest && editState.screenEditing?.editor.property !== 'html-area') {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'secondary policy-request-link';
        button.textContent = '동작 정책 열기';
        button.addEventListener('click', () => policyCommands.openRequestedPolicy(item.policyRequest));
        body.append(button);
      }
      if (inlineDraftAction && item === latest && item.role === 'assistant') {
        const action = document.createElement('button');
        action.type = 'button';
        action.className = 'secondary policy-request-link';
        action.textContent = '정책 초안 작성';
        action.addEventListener('click', () => void composerCommands.proposeFromAuthoring('create'));
        body.append(action);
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
      const id = canvasHistory.search().get('conversation');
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

  return {
    activateConversation,
    captureChatScroll,
    chatBase,
    chatReferences,
    chatWork,
    conversationKey,
    conversationLocation,
    currentConversation,
    historyPositions,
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
  };
}
