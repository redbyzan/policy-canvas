import { mountConversationViews } from './canvas-react/canvas.js';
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
  workspace as workspaceElement,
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
import type { WorkspaceShellView, AttachmentEntry, ConversationViews, TranscriptMessage, WebEvidenceData } from '@policy-canvas/contracts/canvas';
import type { Message } from '../../../../lib/policy.mjs';
import type { Conversation, ScreenWork, Workspace } from '../workspace.js';
import type { createNavigation } from './canvas-navigation.js';
import type { ChatPosition } from '../../../../lib/canvas-navigation.mjs';

/** A conversation row: stored conversation, legacy per-screen history, or a virtual screen-edit chat. */
export type ConversationEntry = Conversation & { designRevision?: string; areaLabel?: string };
type HistoryItem = Message & { pending?: boolean; feedback?: string };
type Feedback = { unrestoredText?: string; stopped?: boolean };
type NewConversation = { state: Workspace; conversationId: string };
type Pending = { key?: string; intent?: string; text?: string; attachments?: AttachmentEntry[]; createdAt?: string };

type Options = {
  areaCommands: {
    screenEditConversations: () => ConversationEntry[];
    screenEditWork: () => { history: Message[] } | undefined;
    openScreenEditConversation: (frameId: string, designRevision: string) => boolean;
    exitScreenEdit: (closeFrame: boolean, redraw?: boolean) => void;
  };
  attachmentsCommands: {
    openAttachmentPreview: (entry: AttachmentEntry, frameId: string | undefined, trigger: HTMLButtonElement, conversationId?: string) => unknown;
  };
  composerCommands: {
    loadComposer: () => void;
    requestedPolicyDraft: (text: string) => unknown;
    proposeFromAuthoring: (action: 'open' | 'create' | 'revise') => unknown;
  };
  navigationCommands: Pick<ReturnType<typeof createNavigation>, 'select' | 'openTab'>;
  policyCommands: {
    activePolicy: (id: string | undefined) => CanvasPolicy | undefined;
    framePolicies: (id: string | undefined) => CanvasPolicy[];
    openRequestedPolicy: (request: NonNullable<Message['policyRequest']>) => unknown;
  };
  shellView: Pick<WorkspaceShellView, 'setLibraryNewDisabled'>;
  shellCommands: { perform: (text: string, action: () => Promise<void>) => Promise<void> };
  startupCommands: { start: () => unknown };
  webCommands: { webEvidence: (source: NonNullable<Message['sources']>[number], frameId: string) => WebEvidenceData };
  workflowCommands: { workflowPrototypeStatus: (entry: ConversationEntry) => string; workflowDraftLink: (id: string) => string };
};

export function createConversations({
  areaCommands,
  attachmentsCommands,
  composerCommands,
  navigationCommands,
  policyCommands,
  shellView,
  shellCommands,
  startupCommands,
  webCommands,
  workflowCommands,
}: Options) {
  const workspace = workspaceElement!;
  let chatScrollFrame = 0;
  const historyPositions = new Map<string, number | null>();
  const messageTimeFormat = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' });
  let views: ConversationViews | undefined;
  const viewsFor = () => views ??= mountConversationViews({ list: ui['conversation-list-items']!,
    library: ui['conversation-library-items']!, transcript: ui.transcript! });
  const conversationTimeFormat = new Intl.DateTimeFormat('ko-KR', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

  function currentConversation(id: string | undefined = dialogueTarget()): Conversation | undefined {
    const conversation = workspaceState.state.conversations?.[conversationState.activeConversationId ?? ''];
    return conversation?.frameId === id ? conversation : undefined;
  }

  function chatWork(id: string | undefined = dialogueTarget()): ScreenWork | Conversation { return currentConversation(id) ?? work(id); }

  function chatReferences(id: string | undefined) {
    return (policyState.referenceFrames.get(conversationKey(id, false)) ?? currentConversation(id)?.references ?? []).filter(item => navigationState.frames.has(item));
  }

  function chatBase(id: string | undefined) {
    const key = conversationKey(id, false);
    if (policyState.revisionBases.has(key)) return policyState.revisionBases.get(key);
    const policyId = currentConversation(id)?.basePolicyId;
    return policyId === 'workspace:approved' ? policyCommands.activePolicy(id) : policyCommands.framePolicies(id).find(policy => policy.id === policyId);
  }

  function conversationKey(id: string | undefined = dialogueTarget(), editing = Boolean(editState.screenEditing)): string {
    return editing ? 'screen-edit:' + (editState.screenEditing?.editor.designRevision ?? id ?? '') : currentConversation(id)?.id ?? id ?? '';
  }

  function conversationEntries(): ConversationEntry[] {
    const legacy = Object.entries(workspaceState.state.screens)
      .filter(([, item]) => item.history.length || item.screenProposal || item.screenReceipt)
      .map(([frameId, item]) => ({ ...item, id: 'screen:' + frameId, frameId,
        frameTitle: navigationState.frames.get(frameId)?.title ?? workspaceState.state.deletedScreens?.[frameId]?.title ?? frameId,
        updatedAt: item.history.at(-1)?.createdAt ?? '' }));
    return [...Object.values(workspaceState.state.conversations ?? {}), ...legacy, ...areaCommands.screenEditConversations()]
      .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
  }

  function conversationTitle(entry: ConversationEntry) {
    const first = entry.history.find(item => item.role === 'user');
    const title = (entry.workflowPolicy?.title || first?.text || first?.attachments?.[0]?.name ||
      workspaceState.state.canvasFiles?.[entry.canvasFileId ?? '']?.name || '새 대화').replace(/\s+/g, ' ').trim().slice(0, 64) || '새 대화';
    return entry.designRevision ? '시안 대화 · ' + entry.areaLabel + ' · ' + title : title;
  }

  function conversationProgress(entry: ConversationEntry) {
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
    ui['conversation-list-empty']!.hidden = entries.length > 0;
    viewsFor().renderList(entries.map(entry => {
      let detail = navigationState.frames.get(entry.frameId)?.title ?? entry.frameTitle +
        (workspaceState.state.deletedScreens?.[entry.frameId] ? ' · 삭제된 화면' : ' · 연결할 화면 없음');
      const progress = conversationProgress(entry);
      if (progress) detail += ' · ' + progress;
      if (entry.updatedAt) {
        const date = new Date(entry.updatedAt);
        if (Number.isFinite(date.getTime())) detail += ' · ' + date.toLocaleString('ko-KR', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      }
      return { id: entry.id, title: conversationTitle(entry), detail, active: entry.id === active, disabled: Boolean(activity.busy),
        onSelect() {
          activateConversation(entry.id, true);
          if (ui['conversation-list']!.matches(':popover-open')) ui['conversation-list']!.hidePopover();
          if (!entry.designRevision) ui.message!.focus({ preventScroll: true });
        } };
    }));
  }

  function conversationLocation(entry: ConversationEntry, path = '/conversations') {
    const params = new URLSearchParams({ conversation: entry.id, panel: 'ai' });
    if (!isProjectPolicyConversation(entry)) params.set('screen', workspaceState.conversationResumeFrames[entry.id] ?? entry.frameId);
    return projectUrl((entry.designRevision ? '/' : path) + '?' + params);
  }

  function isProjectPolicyConversation(entry: ConversationEntry | undefined) { return Boolean(entry && entry.frameId === workspaceState.projectPolicyContext?.id); }

  function renderConversationLibrary() {
    if (!conversationLibrary || !navigationState.libraryLoaded) return;
    const entries = conversationEntries();
    const query = ui['conversation-library-filter']!.value!.trim().toLocaleLowerCase('ko');
    const filtered = entries.filter(entry => !query || [conversationTitle(entry), navigationState.frames.get(entry.frameId)?.title ?? entry.frameTitle,
      conversationProgress(entry), ...entry.history.map(message => message.text)].some(text => text?.toLocaleLowerCase('ko').includes(query)));
    const statusText = filtered.length ? '대화 ' + filtered.length.toLocaleString('ko-KR') + '개' :
      query ? '검색 조건에 맞는 대화가 없습니다.' : '이 프로젝트에 저장된 대화가 없습니다.';
    if (ui['conversation-library-status']!.textContent !== statusText) ui['conversation-library-status']!.textContent = statusText;
    ui['conversation-library-filter']!.disabled = !entries.length;
    shellView.setLibraryNewDisabled(activity.busy || !navigationState.frames.size);
    ui['conversation-library-retry']!.hidden = true;
    viewsFor().renderLibrary(filtered.map(entry => {
      const date = new Date(entry.updatedAt);
      return { id: entry.id, href: conversationLocation(entry), title: conversationTitle(entry),
        current: entry.id === conversationState.activeConversationId && workspace.hasAttribute('data-library-detail'),
        time: Number.isFinite(date.getTime()) ? { iso: date.toISOString(), text: conversationTimeFormat.format(date), label: reviewTimeFormat.format(date) } : undefined,
        onOpen(event) {
          if (entry.designRevision || event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
          event.preventDefault();
          if (activateConversation(entry.id, true)) ui['conversation-library-detail-title']!.focus({ preventScroll: true });
        } };
    }));
    ui['conversation-library-empty-title']!.textContent = entries.length ? '대화를 선택하세요' : '첫 대화를 시작하세요';
    ui['conversation-library-empty-copy']!.textContent = entries.length ? '진행 중인 정책, 화면, 프로토타입을 이어서 확인할 수 있습니다.' :
      '작업 기준 화면을 고르면 같은 프로젝트에서 대화를 시작합니다.';
  }

  function renderConversationLibraryDetail() {
    if (!conversationLibrary || !workspace.hasAttribute('data-library-detail')) return;
    const entry = conversationEntries().find(item => item.id === conversationState.activeConversationId);
    if (!entry) return;
    const frame = navigationState.frames.get(entry.screenReceipt?.id ?? '') ?? navigationState.frames.get(entry.frameId) ?? navigationState.frames.get(workspaceState.conversationResumeFrames[entry.id] ?? '');
    ui['conversation-library-detail-title']!.textContent = conversationTitle(entry);
    ui['conversation-library-detail-frame']!.textContent = frame?.title ?? (isProjectPolicyConversation(entry) ? '화면을 연결하기 전' :
      entry.frameTitle + (workspaceState.state.deletedScreens?.[entry.frameId] ? ' · 삭제된 화면' : ' · 작업 화면 연결 없음'));
    (ui['conversation-library-open-canvas'] as HTMLAnchorElement).href = isProjectPolicyConversation(entry) && entry.screenReceipt ?
      workflowCommands.workflowDraftLink(entry.screenReceipt.id) : conversationLocation(entry, '/');
    ui['conversation-library-open-canvas']!.hidden = !frame;
  }

  function activateConversation(id: string | null | undefined, remember = false) {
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
      ui['conversation-library-empty']!.hidden = true;
      renderConversationLibraryDetail();
      renderConversationLibrary();
    }
    return true;
  }

  function rememberConversation(id: string, frameId: string) {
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
    ui['conversation-library-empty']!.hidden = false;
    renderConversationLibrary();
    ui['conversation-library-title']!.focus({ preventScroll: true });
  }

  function historyAtEnd(distance = 44) {
    return ui.history!.scrollHeight - ui.history!.clientHeight - ui.history!.scrollTop < distance;
  }

  function captureChatScroll(): ChatPosition | undefined {
    if (historyAtEnd(2)) return { key: conversationKey(), end: true };
    const top = ui.history!.getBoundingClientRect().top;
    const message = [...ui.transcript!.children].find(item => item.getBoundingClientRect().bottom > top);
    if (message) return { key: conversationKey(), message, offset: message.getBoundingClientRect().top - top };
  }

  function restoreChatScroll(position?: ChatPosition) {
    if (!position) return;
    cancelAnimationFrame(chatScrollFrame);
    chatScrollFrame = requestAnimationFrame(() => {
      if (!conversationActive() || !ui.history!.clientHeight || conversationKey() !== position.key) return;
      if ('end' in position) ui.history!.scrollTop = ui.history!.scrollHeight;
      else if (position.message.isConnected) {
        const offset = position.message.getBoundingClientRect().top - ui.history!.getBoundingClientRect().top;
        ui.history!.scrollTop += offset - position.offset;
      }
      renderLatestResponse();
    });
  }

  function saveHistoryPosition() {
    if (!dialogueTarget() || !ui.history!.clientHeight) return;
    historyPositions.set(conversationKey(), historyAtEnd() ? null : ui.history!.scrollTop);
  }

  function restoreHistoryPosition() {
    const key = conversationKey();
    requestAnimationFrame(() => {
      if (conversationKey() !== key || !conversationActive()) return;
      ui.history!.scrollTop = historyPositions.get(key) ?? ui.history!.scrollHeight;
      renderLatestResponse();
    });
  }

  const copyActions = {
    copy: (value: string, trigger: HTMLButtonElement) => copyText(value, trigger),
    setStatus: (text: string) => { ui['message-copy-status']!.textContent = text; },
    fail: () => notice('메시지를 복사하지 못했습니다.', true),
  };

  function messageTime(item: Message) {
    const date = typeof item.createdAt === 'string' ? new Date(item.createdAt) : undefined;
    return date && Number.isFinite(date.getTime()) ? { iso: date.toISOString(), text: messageTimeFormat.format(date) } : undefined;
  }

  function renderHistory() {
    const id = dialogueTarget();
    const key = conversationKey(id);
    const history: HistoryItem[] = editState.screenEditing ? areaCommands.screenEditWork()?.history ?? [] : chatWork(id).history;
    const pending: Pending | undefined = conversationState.dialoguePending?.key === key && conversationState.dialoguePending.intent !== 'propose' ? conversationState.dialoguePending : undefined;
    const feedback: Feedback | undefined = conversationState.dialogueFeedback.get(key);
    const messages: { item: HistoryItem; key: string }[] = history.map((item, index) => ({ item, key: String(index) }));
    const authoring = currentConversation(id)?.policyAuthoring;
    const lastRequest = [...history].reverse().find(item => item.role === 'user')?.text ?? '';
    const inlineDraftAction = !editState.screenEditing && authoring && !authoring.pending && !work(id).draft &&
      !conversationState.dialoguePending && composerCommands.requestedPolicyDraft(lastRequest);
    const latest = history.at(-1);
    if (feedback?.unrestoredText) messages.push({ key: 'feedback', item: { role: 'user', text: feedback.unrestoredText, feedback: feedback.stopped ? '응답 중지됨' : '응답 확인 실패' } });
    if (pending) messages.push({ key: 'pending', item: { role: 'user', text: pending.text ?? '', attachments: pending.attachments,
      createdAt: pending.createdAt, pending: true } });
    const conversationId = currentConversation(id)?.id;
    viewsFor().renderTranscript({
      conversationKey: key,
      intro: !editState.screenEditing && id === workspaceState.areaInspectionFrame ? '캔버스에서 영역을 선택하면 바로 요청을 작성할 수 있습니다.' : undefined,
      copy: copyActions,
      openAttachment: (entry, trigger) => void attachmentsCommands.openAttachmentPreview(entry, id, trigger, conversationId),
      messages: messages.map(({ item, key: messageKey }) => ({
        key: messageKey,
        role: item.role,
        pending: Boolean(item.pending),
        feedback: item.feedback,
        text: item.text,
        attachments: item.attachments,
        copyable: Boolean(item.text && !item.pending),
        time: messageTime(item),
        sources: item.role === 'assistant' ? item.sources?.map(source => {
          const text = source.kind === 'web' ? '웹 화면 · ' + source.label : source.label + ' · 버전 ' + source.version;
          return { text, web: source.kind === 'web' && (source.web || source.preview) && !editState.screenEditing ?
            webCommands.webEvidence(source, id!) : undefined };
        }) : undefined,
        onOpenPolicy: item.role === 'assistant' && item.policyRequest && editState.screenEditing?.editor.property !== 'html-area' ?
          () => policyCommands.openRequestedPolicy(item.policyRequest!) : undefined,
        onDraft: inlineDraftAction && item === latest && item.role === 'assistant' ?
          () => void composerCommands.proposeFromAuthoring('create') : undefined,
      })),
    });
  }

  function renderLatestResponse() {
    const unread = conversationState.unreadResponses.has(conversationKey());
    const button = ui['latest-response']!;
    button.hidden = !unread && (!ui.history!.clientHeight || historyAtEnd(2));
    const label = unread ? '최신 응답 보기' : '최신 메시지';
    if (button.textContent !== label) button.textContent = label;
  }

  function mount() {
    ui['conversation-list']!.addEventListener('toggle', event => {
      if (event.newState === 'open') renderConversationList();
    });

    ui['new-conversation']!.addEventListener('click', () => {
      if (!navigationState.selected) return;
      void shellCommands.perform('', async () => {
        const result = await request<NewConversation>('/api/conversations', { frameId: navigationState.selected });
        workspaceState.state = result.state;
        activateConversation(result.conversationId, true);
        ui.message!.focus({ preventScroll: true });
      });
    });

    ui['conversation-library-filter']!.addEventListener('input', renderConversationLibrary);

    ui['conversation-library-retry']!.addEventListener('click', () => startupCommands.start());

    ui['conversation-library-back']!.addEventListener('click', () => {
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

    ui['conversation-library-return-chat']!.addEventListener('click', () => {
      navigationCommands.openTab('ai');
      ui['conversation-library-detail-title']!.focus({ preventScroll: true });
    });

    if (conversationLibrary) window.addEventListener('popstate', () => {
      const id = canvasHistory.search().get('conversation');
      if (!id || !activateConversation(id)) showConversationList();
      else ui['conversation-library-detail-title']!.focus({ preventScroll: true });
    });

    ui['conversation-library-new']!.addEventListener('click', () => {
      const select = ui['conversation-library-new-frame']!;
      select.replaceChildren(...Array.from(navigationState.frames.values(), frame => new Option(frame.title, frame.id)));
      if (navigationState.selected && navigationState.frames.has(navigationState.selected)) select.value = navigationState.selected;
      ui['conversation-library-new-error']!.hidden = true;
      (ui['conversation-library-new-dialog'] as HTMLDialogElement).showModal();
      select.focus();
    });

    ui['conversation-library-cancel']!.addEventListener('click', () => (ui['conversation-library-new-dialog'] as HTMLDialogElement).close());

    ui['conversation-library-new-form']!.addEventListener('submit', event => {
      event.preventDefault();
      const frameId = ui['conversation-library-new-frame']!.value ?? '';
      if (activity.busy || !navigationState.frames.has(frameId)) return;
      const submit = ui['conversation-library-create']!;
      const error = ui['conversation-library-new-error']!;
      submit.disabled = true;
      error.hidden = true;
      void shellCommands.perform('', async () => {
        try {
          const result = await request<NewConversation>('/api/conversations', { frameId });
          workspaceState.state = result.state;
          (ui['conversation-library-new-dialog'] as HTMLDialogElement).close();
          if (activateConversation(result.conversationId, true)) ui['conversation-library-detail-title']!.focus({ preventScroll: true });
        } catch (failure) {
          error.textContent = failure instanceof Error ? failure.message : String(failure);
          error.hidden = false;
        } finally { submit.disabled = false; }
      });
    });

    ui.history!.addEventListener('scroll', () => {
      if (historyAtEnd(2)) conversationState.unreadResponses.delete(conversationKey());
      renderLatestResponse();
    }, { passive: true });

    ui['latest-response']!.addEventListener('click', () => {
      const id = conversationKey();
      conversationState.unreadResponses.delete(id);
      historyPositions.set(id, null);
      ui.history!.focus({ preventScroll: true });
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
