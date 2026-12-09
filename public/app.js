import { isSuggestionKey, isVirtualSpace, suggestedComposerText, supportsSpaceAcceptance } from './composer-suggestion.js';
import { attachmentAccept, attachmentBytes, attachmentFormat, attachmentLimit } from './attachment-rules.mjs';
import { reviewPrototypeUrl } from './review-prototype.mjs';
import { designBaselineValue, designPropertyLabel, matchesDesignArea } from './composer-edit.mjs';

const ui = Object.fromEntries([...document.querySelectorAll('[id]')].map(element => [element.id, element]));
const board = ui['board-frame'];
const areaComposer = ui['canvas-selection'];
const areaMessage = ui['canvas-message'];
const workspace = document.querySelector('.workspace');
const chatResize = ui['chat-resize'];
const chatWidthKey = 'policy-canvas.tablet-chat-width';
const minChatWidth = 320;
let preferredChatWidth = minChatWidth;
let chatDrag;
let chatScrollFrame;
const projectPath = /^\/p\/[a-z0-9-]+(?=\/|$)/.exec(location.pathname)?.[0] ?? '';
const projectUrl = path => projectPath + path;
const pageParams = new URLSearchParams(location.search);
const pmMode = pageParams.get('review') === 'pm';
const openDialogueOnLoad = pageParams.get('panel') === 'ai' || pageParams.get('chat') === 'center';
const reviewLinkScreen = pageParams.get('panel') === 'policy' ? pageParams.get('screen') : null;
const reviewLinkDigest = pageParams.get('draft');
let lastScreenKey;
const portraitTouch = matchMedia('(orientation: portrait) and (pointer: coarse) and (max-width: 1440px)');
const panels = ['screen', 'policy', 'prototype', 'ai'];
const frames = new Map();
const messageDrafts = new Map();
const areaDrafts = new Map();
const attachmentDrafts = new Map();
const attachmentNotices = new Map();
const acceptedSuggestions = new Map();
const allowSpaceForSuggestion = supportsSpaceAcceptance(navigator);
const defaultMessageGuide = '이 화면에서 정할 동작을 설명해 주세요.';
let messageGuide = defaultMessageGuide;
let composing = false;
const historyPositions = new Map();
const dialogueFeedback = new Map();
const unreadResponses = new Set();
const messageTimeFormat = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' });
const reviewTimeFormat = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' });
const policies = new Map();
const referenceFrames = new Map();
const revisionBases = new Map();
let state = { revision: 0, screens: {} };
let project;
let proposals = [];
let reviewPrototypes = [];
let sourceBaseHidden = true;
let requestKey;
let developmentRequestSession;
let frameEditor;
let frameEditors = [];
let areaInspectionFrame;
let projectDesign;
let screenEditing;
let selectedArea;
let areaPoint;
let areaComposerOpen = false;
let openingAreaRequest;
let dialogueArea;
let selected;
let target;
let policyId;
let candidateId;
let reviewMode = 'changes';
let reviewFrame;
let inspection;
let inspectionFailure;
let tab = 'screen';
let ready = false;
let busy = false;
let currentRun;
let activeExample;
let activeDesign;
let designPreviewRevision;
let pmReview;
let pmSession;
let reportedPass;
let noticeTimer;
let verifiedDevice = false;
let boardTimer;
let boardReopening = false;
let boardVisible = false;
let reviewLinkHandled = false;
let editingFrame;
let dialoguePending;
let attachmentPreview;
let handoffFrameId;
let handoffSession;
let handoffReviewSession;

function boardAction(type, detail = {}) {
  board.contentWindow?.postMessage({ type, ...detail }, location.origin);
}

function notice(text, error = false, linger = false) {
  clearTimeout(noticeTimer);
  ui.notice.textContent = text;
  ui.notice.classList.toggle('error', error);
  ui.notice.hidden = !text;
  if (text && !linger) noticeTimer = setTimeout(() => { ui.notice.hidden = true; }, 4500);
}

async function request(path, body, signal) {
  const response = await fetch(projectUrl(path), body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Policy-Session': requestKey },
    body: JSON.stringify({ revision: state.revision, frameId: selected, ...body }), signal,
  } : undefined);
  if (response.status === 401) throw new Error('이 브라우저에서 기기를 다시 연결해 주세요.');
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error || '요청이 완료되지 않았습니다.'), { status: response.status });
  return data;
}

function setProperties(open) {
  if (!open && tab === 'ai' && workspace.hasAttribute('data-properties')) saveHistoryPosition();
  if (!open && workspace.hasAttribute('data-source-focus')) setSourceFocus(false);
  workspace.toggleAttribute('data-properties', open);
  updatePanelControls();
}

function updatePanelControls() {
  const compactCanvas = document.body.hasAttribute('data-compact');
  const expanded = workspace.hasAttribute('data-properties');
  ui['ai-toggle'].setAttribute('aria-expanded', String(tab === 'ai' && (!compactCanvas || expanded)));
  ui['properties-toggle'].setAttribute('aria-expanded', String(tab !== 'ai' && expanded));
}

function maxChatWidth() {
  return Math.max(minChatWidth, Math.floor(workspace.clientWidth * 0.55));
}

function setChatWidth(value) {
  const maximum = maxChatWidth();
  const width = Math.min(maximum, Math.max(minChatWidth, Math.round(value)));
  workspace.style.setProperty('--tablet-chat-width', width + 'px');
  chatResize.setAttribute('aria-valuemin', String(minChatWidth));
  chatResize.setAttribute('aria-valuemax', String(maximum));
  chatResize.setAttribute('aria-valuenow', String(width));
  chatResize.setAttribute('aria-valuetext', width + '픽셀');
  ui['chat-resize-preview'].textContent = width + ' px';
  return width;
}

function saveChatWidth(width) {
  preferredChatWidth = setChatWidth(width);
  try { localStorage.setItem(chatWidthKey, String(preferredChatWidth)); } catch { /* this session keeps the size */ }
}

try { preferredChatWidth = Number(localStorage.getItem(chatWidthKey)) || minChatWidth; }
catch { /* the initial width still applies */ }
setChatWidth(preferredChatWidth);
new ResizeObserver(() => setChatWidth(chatDrag?.width ?? preferredChatWidth)).observe(workspace);

chatResize.addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0) return;
  chatDrag = { id: event.pointerId, x: event.clientX, startWidth: ui.inspector.getBoundingClientRect().width,
    position: captureChatScroll() };
  chatResize.setPointerCapture(event.pointerId);
  workspace.setAttribute('data-chat-resizing', '');
});
chatResize.addEventListener('pointermove', event => {
  if (event.pointerId !== chatDrag?.id) return;
  chatDrag.width = setChatWidth(chatDrag.startWidth + chatDrag.x - event.clientX);
  restoreChatScroll(chatDrag.position);
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  chatResize.addEventListener(type, event => {
    if (event.pointerId !== chatDrag?.id) return;
    const { width, position } = chatDrag;
    chatDrag = undefined;
    workspace.removeAttribute('data-chat-resizing');
    if (type === 'pointerup' && width !== undefined) saveChatWidth(width);
    else setChatWidth(preferredChatWidth);
    restoreChatScroll(position);
  });
}
chatResize.addEventListener('keydown', event => {
  const current = Number(chatResize.getAttribute('aria-valuenow'));
  const width = { ArrowLeft: current + 24, ArrowRight: current - 24, Home: minChatWidth, End: maxChatWidth() }[event.key];
  if (typeof width !== 'number') return;
  event.preventDefault();
  const position = captureChatScroll();
  saveChatWidth(width);
  restoreChatScroll(position);
});

function updatePanelHeading() {
  const frame = frames.get(policyTarget());
  const conversation = tab === 'ai' && !reviewFrame;
  ui.inspector.toggleAttribute('data-conversation', conversation);
  const closeLabel = conversation ? '채팅 닫기' : '화면 검토 닫기';
  ui['properties-close'].setAttribute('aria-label', closeLabel);
  ui['properties-close'].title = closeLabel;
  ui['screen-title'].textContent = tab === 'ai' ? (screenEditing ? '화면 수정 대화' : reviewFrame ? '정책 검토' : 'AI 정책 대화')
    : frame?.title ?? '선택한 화면';
  ui['screen-type'].textContent = frame ? frame.surface + ' · ' + frame.device : '';
  ui['screen-type'].hidden = tab === 'ai' || !frame;
}

function conversationActive() { return tab === 'ai'; }
function dialogueTarget() { return target ?? selected; }

function openTab(next, reveal = true) {
  if (tab === 'ai' && next !== 'ai') saveHistoryPosition();
  if (next !== 'ai' && screenEditing) exitScreenEdit(true, false);
  const openingConversation = next === 'ai' && tab !== 'ai';
  tab = next;
  if (openingConversation) {
    target ??= selected;
    loadComposer();
  }
  workspace.toggleAttribute('data-policy-work', Boolean(selected));
  ui['tab-ai'].hidden = tab !== 'ai';
  updatePanelHeading();
  for (const candidate of panels) {
    ui['panel-' + candidate].hidden = candidate !== next;
    ui['tab-' + candidate].setAttribute('aria-pressed', String(next === candidate));
  }
  if (reveal) setProperties(true);
  else updatePanelControls();
  renderWork();
  if (next === 'ai') {
    renderHistory();
    restoreHistoryPosition();
  }
}

function policyTarget() { return tab === 'ai' ? target ?? selected : selected; }
function work(id = policyTarget()) { return state.screens[id] ?? { history: [] }; }
function changedReviewLink(id) {
  return id === reviewLinkScreen && /^[a-f0-9]{64}$/.test(reviewLinkDigest ?? '') &&
    work(id).draft?.digest !== reviewLinkDigest;
}
function screenEditWork(editor = screenEditing?.editor) {
  if (!editor) return;
  const record = work(editor.frameId);
  return [record.screenEdit, ...(record.screenEditArchive ?? [])].find(edit =>
    edit?.artifact === editor.artifact && edit.designRevision === editor.designRevision &&
    [edit.applied, edit.preview].every(value => value === undefined || Object.hasOwn(editor.spacing, value)));
}
function conversationKey(id = dialogueTarget(), editing = Boolean(screenEditing)) {
  return editing ? 'screen-edit:' + (screenEditing?.editor.designRevision ?? id) : id;
}
function framePolicies(id) {
  return [...(frames.get(id)?.policies ?? []), ...(work(id).links ?? [])];
}

function currentDraft(id = policyTarget()) {
  const draft = work(id).draft;
  if (!project || !draft || (draft.manifest.frameId ?? 'layout') !== id) return false;
  const frame = frames.get(id);
  if (draft.manifest.interaction === 'document-review') {
    return Boolean(frame && draft.manifest.artifact === (frame.artifact || project.artifact) &&
      draft.manifest.commit === (frame.commit || project.commit));
  }
  return project.artifact === draft.manifest.artifact && (!draft.manifest.commit || draft.manifest.commit === project.commit);
}

function approved(id = policyTarget()) {
  const record = work(id);
  return currentDraft(id) && record.approved?.digest === record.draft.digest;
}

// A registered prototype is offered only for the screen's exact current draft digest.
// A review link made for an older draft never reaches a newer draft's prototype.
function reviewPrototypeFor(id = selected) {
  const draft = work(id).draft;
  if (!id || !draft || !currentDraft(id) || changedReviewLink(id)) return;
  const entry = reviewPrototypes.find(item => item?.frameId === id && item.digest === draft.digest);
  const url = entry && reviewPrototypeUrl(entry.url);
  if (url && typeof entry.label === 'string') return { label: entry.label, digest: entry.digest, url };
}

function syncSource() {
  const text = ui.source.textContent;
  // One approved copy: hide the editor-side source only while the identical current approval is
  // already shown by the policy reader. Pending, stale, previous or different text stays visible.
  const duplicate = Boolean(text) && approved(policyTarget()) && !ui['policy-read'].hidden &&
    policyId === 'workspace:approved' && ui['policy-doc'].textContent === text;
  ui.source.hidden = sourceBaseHidden || duplicate;
}

function historyAtEnd(distance = 44) {
  return ui.history.scrollHeight - ui.history.clientHeight - ui.history.scrollTop < distance;
}

function captureChatScroll() {
  if (historyAtEnd(2)) return { frameId: dialogueTarget(), end: true };
  const top = ui.history.getBoundingClientRect().top;
  const message = [...ui.transcript.children].find(item => item.getBoundingClientRect().bottom > top);
  if (message) return { frameId: dialogueTarget(), message, offset: message.getBoundingClientRect().top - top };
}

function restoreChatScroll(position) {
  if (!position) return;
  cancelAnimationFrame(chatScrollFrame);
  chatScrollFrame = requestAnimationFrame(() => {
    if (!conversationActive() || !ui.history.clientHeight || dialogueTarget() !== position.frameId) return;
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
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value);
      else {
        const temporary = document.createElement('textarea');
        temporary.className = 'sr-only';
        temporary.tabIndex = -1;
        temporary.value = value;
        document.body.append(temporary);
        try {
          temporary.select();
          if (!document.execCommand('copy')) throw new Error('복사 실패');
        } finally {
          temporary.remove();
          copy.focus({ preventScroll: true });
        }
      }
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
  const history = screenEditing ? screenEditWork()?.history ?? [] : work(id).history;
  const pending = dialoguePending?.key === conversationKey(id) && dialoguePending.intent !== 'propose' ? dialoguePending : undefined;
  const feedback = dialogueFeedback.get(conversationKey(id));
  const messages = [...history];
  if (feedback?.unrestoredText) messages.push({ role: 'user', text: feedback.unrestoredText, feedback: feedback.stopped ? '응답 중지됨' : '응답 확인 실패' });
  if (pending) messages.push({ role: 'user', text: pending.text, attachments: pending.attachments,
    createdAt: pending.createdAt, pending: true });
  if (!messages.length) {
    const intro = document.createElement('p');
    intro.className = 'intro';
    intro.textContent = '캔버스에서 영역을 선택하면 바로 요청을 작성할 수 있습니다.';
    ui.transcript.replaceChildren(...(!screenEditing && id === areaInspectionFrame ? [intro] : []));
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
      list.append(...item.attachments.map(entry => attachmentChip(entry, id)));
      body.append(list);
    }
    if (item.text) {
      const content = document.createElement('p');
      content.textContent = item.text;
      body.append(content);
    }
    message.append(body);
    const actions = messageActions(item);
    if (actions) message.append(actions);
    return message;
  }));
}

function renderLatestResponse() {
  const unread = unreadResponses.has(conversationKey());
  const button = ui['latest-response'];
  button.hidden = !unread && (!ui.history.clientHeight || historyAtEnd(2));
  const label = unread ? '최신 응답 보기' : '최신 메시지';
  if (button.textContent !== label) button.textContent = label;
}

ui.history.addEventListener('scroll', () => {
  if (historyAtEnd(2)) unreadResponses.delete(conversationKey());
  renderLatestResponse();
}, { passive: true });
ui['latest-response'].addEventListener('click', () => {
  const id = conversationKey();
  unreadResponses.delete(id);
  historyPositions.set(id, null);
  ui.history.focus({ preventScroll: true });
  restoreHistoryPosition();
  renderLatestResponse();
});

function composerSuggestion() {
  if (!conversationActive() || busy || reviewFrame || screenEditing || ui.message.value || attachmentDrafts.get(dialogueTarget())?.length) return;
  const id = dialogueTarget();
  const history = work(id).history;
  if (acceptedSuggestions.get(id) !== history.length) {
    return suggestedComposerText(frames.get(id), history);
  }
}

function acceptComposerSuggestion(event) {
  if (composing) return false;
  const text = composerSuggestion();
  if (!text) return false;
  event.preventDefault();
  acceptedSuggestions.set(dialogueTarget(), work(dialogueTarget()).history.length);
  ui.message.value = text;
  ui.message.setSelectionRange(text.length, text.length);
  ui.message.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}

function renderComposerSuggestion(suggestion) {
  const text = suggestion ?? '';
  const ending = text.lastIndexOf(' ') + 1;
  ui.message.placeholder = suggestion || messageGuide;
  ui['composer-suggestion'].hidden = !suggestion;
  if (suggestion) ui.message.setAttribute('aria-describedby', 'suggestion-hint');
  else ui.message.removeAttribute('aria-describedby');
  ui['suggestion-text'].textContent = text.slice(0, ending);
  ui['suggestion-last-word'].textContent = text.slice(ending);
  ui['suggestion-hint'].textContent = allowSpaceForSuggestion ? '제안 입력 · 스페이스' : '제안 입력 · Tab 또는 →';
}

function renderScreenEdit() {
  ui['screen-edit-controls'].hidden = !screenEditing;
  if (!screenEditing) return;
  const { editor } = screenEditing;
  const edit = screenEditWork();
  const current = edit?.preview ?? edit?.applied;
  const displayed = screenEditing.original ? null : current ?? null;
  const spacing = displayed ? editor.spacing[displayed] : designBaselineValue(editor);
  ui['screen-edit-design'].textContent = editor.design.label + ' · ' + editor.design.version;
  ui['screen-edit-status'].textContent = screenEditing.selected
    ? editor.label + ' · ' + designPropertyLabel(editor.property) + ' ' + spacing + 'px' : '캔버스에서 ' + editor.label + ' 영역을 선택하세요.';
  ui['screen-edit-compare'].hidden = !current || !screenEditing.selected;
  ui['screen-edit-compare'].textContent = screenEditing.original ? '수정 시안 보기' : '원본 보기';
  ui['screen-edit-apply'].hidden = !edit?.preview || !screenEditing.selected;
  ui['screen-edit-discard'].hidden = ui['screen-edit-apply'].hidden;
  ui['screen-edit-reset'].hidden = !edit?.applied || !screenEditing.selected;
  for (const action of ['compare', 'apply', 'discard', 'reset']) ui['screen-edit-' + action].disabled = busy;
  if (screenEditing.original) ui['screen-edit-apply'].disabled = true;
  if (screenEditing.selected && screenEditing.displayed !== displayed) {
    screenEditing.displayed = displayed;
    boardAction('workspace:edit-spacing', { frameId: editor.frameId, designRevision: editor.designRevision, spacing: displayed });
  }
}

function exitScreenEdit(closeFrame, redraw = true) {
  if (!screenEditing) return;
  if (conversationActive()) saveHistoryPosition();
  screenEditing = undefined;
  openingAreaRequest = undefined;
  workspace.removeAttribute('data-screen-edit');
  if (closeFrame) boardAction('workspace:edit-close');
  loadComposer();
  if (redraw && conversationActive()) openTab('ai', false);
}

function startScreenEdit(area, editor = frameEditor) {
  if (busy) return;
  if (screenEditing && !area) return exitScreenEdit(true);
  if (!editor || selected !== editor.frameId) return;
  if (area && screenEditing?.editor.designRevision === editor.designRevision) {
    screenEditing.selection = area;
    renderAreaContext();
    return;
  }
  if (conversationActive()) saveHistoryPosition();
  if (workspace.hasAttribute('data-source-focus')) setSourceFocus(false);
  target = selected;
  reviewFrame = undefined;
  screenEditing = { editor, selected: false, original: false, selection: area };
  designPreviewRevision = editor.designRevision;
  workspace.setAttribute('data-screen-edit', '');
  loadComposer();
  openTab('ai');
  boardAction('workspace:edit-open', { frameId: editor.frameId,
    designRevision: editor.designRevision, preselected: area ? editor.domId ?? editor.component : undefined });
}
ui['edit-screen'].addEventListener('click', () => startScreenEdit());

function areaForDialogue(frameId) {
  if (screenEditing) return screenEditing.selection;
  return dialogueArea?.frameId === frameId ? dialogueArea : undefined;
}

function areaDraftKey(area) {
  return JSON.stringify([area.frameId, area.anchor.cssPath]);
}

function areaEditor(area) {
  return area && frameEditors.find(editor => editor.frameId === area.frameId && matchesDesignArea(editor, area.anchor));
}

function positionAreaComposer() {
  const { clientWidth: width, clientHeight: height } = board;
  const { x, y } = areaPoint ?? {};
  areaComposer.hidden = !areaComposerOpen || x === undefined || x < 0 || x > width || y < 0 || y > height;
  if (areaComposer.hidden) return;
  const padding = 8;
  const gap = 12;
  const { offsetWidth, offsetHeight } = areaComposer;
  const left = x + gap + offsetWidth + padding <= width ? x + gap : x - gap - offsetWidth;
  const top = y + gap + offsetHeight + padding <= height ? y + gap : y - gap - offsetHeight;
  areaComposer.style.left = Math.max(padding, Math.min(left, width - offsetWidth - padding)) + 'px';
  areaComposer.style.top = Math.max(padding, Math.min(top, height - offsetHeight - padding)) + 'px';
}

function renderAreaContext() {
  const attached = conversationActive() ? areaForDialogue(dialogueTarget()) : undefined;
  const visible = selectedArea?.frameId === selected ? selectedArea : undefined;
  const editor = areaEditor(visible);
  ui['canvas-selection-name'].textContent = visible?.label ?? '';
  ui['canvas-selection-property'].hidden = !editor;
  ui['canvas-selection-property'].textContent = editor ? designPropertyLabel(editor.property) : '';
  ui['canvas-selection-send'].textContent = editor ? '시안 만들기' : '보내기';
  ui['canvas-selection-send'].disabled = ui['canvas-selection-question'].disabled =
    !visible || !ready || busy || Boolean(openingAreaRequest) || !areaMessage.value.trim();
  ui['canvas-selection-question'].hidden = !editor;
  positionAreaComposer();
  ui['ai-area-context'].hidden = !attached;
  ui['ai-area-name'].textContent = attached?.label ?? '';
  ui['ai-area-clear'].hidden = Boolean(screenEditing);
}

areaComposer.addEventListener('submit', event => {
  event.preventDefault();
  const area = selectedArea;
  if (!area || area.frameId !== selected || ui['canvas-selection-send'].disabled) return;
  const areaRequest = { area, text: areaMessage.value };
  areaComposerOpen = false;
  const editor = areaEditor(area);
  if (editor && event.submitter !== ui['canvas-selection-question']) {
    startScreenEdit(area, editor);
    if (screenEditing.selected) sendDialogue('design', areaRequest);
    else openingAreaRequest = areaRequest;
    renderComposer();
    return;
  }
  if (conversationActive()) saveHistoryPosition();
  if (screenEditing) exitScreenEdit(true, false);
  target = area.frameId;
  dialogueArea = area;
  reviewFrame = undefined;
  openTab('ai');
  loadComposer();
  sendDialogue('chat', areaRequest);
});
areaMessage.addEventListener('input', () => {
  if (selectedArea) {
    const key = areaDraftKey(selectedArea);
    if (areaMessage.value) areaDrafts.set(key, areaMessage.value);
    else areaDrafts.delete(key);
  }
  renderAreaContext();
});
areaMessage.addEventListener('keydown', event => {
  if (event.isComposing || event.keyCode === 229) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    ui['canvas-selection-clear'].click();
  } else if (event.key === 'Enter' && !event.shiftKey && !matchMedia('(pointer: coarse)').matches) {
    event.preventDefault();
    if (!ui['canvas-selection-send'].disabled) areaComposer.requestSubmit(ui['canvas-selection-send']);
  }
});
ui['canvas-selection-clear'].addEventListener('click', () => {
  if (dialogueArea === selectedArea) dialogueArea = undefined;
  selectedArea = undefined;
  areaComposerOpen = false;
  boardAction('workspace:area-clear');
  renderAreaContext();
  board.focus({ preventScroll: true });
});
ui['ai-area-clear'].addEventListener('click', () => {
  if (dialogueArea === selectedArea) {
    selectedArea = undefined;
    areaComposerOpen = false;
    boardAction('workspace:area-clear');
  }
  dialogueArea = undefined;
  renderAreaContext();
  ui.message.focus({ preventScroll: true });
});

ui['screen-edit-compare'].addEventListener('click', () => {
  if (!screenEditing?.selected) return;
  screenEditing.original = !screenEditing.original;
  renderScreenEdit();
});
for (const action of ['apply', 'discard', 'reset']) {
  ui['screen-edit-' + action].addEventListener('click', () => {
    if (!screenEditing?.selected) return;
    void perform('', async () => {
      const { editor } = screenEditing;
      state = await request('/api/screen-edit', { frameId: editor.frameId, artifact: editor.artifact,
        designRevision: editor.designRevision, action });
      if (screenEditing) screenEditing.original = false;
    });
  });
}

function attachmentChip(entry, frameId) {
  const { name, kind, preview, file, previewId } = entry;
  const item = document.createElement('li');
  item.className = 'attachment-chip';
  const control = document.createElement(file || previewId ? 'button' : 'span');
  control.className = 'attachment-open';
  if (control instanceof HTMLButtonElement) {
    control.type = 'button';
    control.setAttribute('aria-label', name + ' 미리보기');
    control.setAttribute('aria-haspopup', 'dialog');
    control.addEventListener('click', () => void openAttachmentPreview(entry, frameId, control));
  }
  const label = document.createElement('span');
  label.textContent = name;
  label.title = name;
  if (preview) {
    const image = document.createElement('img');
    image.src = preview;
    image.alt = '';
    control.append(image);
  } else {
    const icon = document.createElement('i');
    icon.dataset.kind = kind;
    icon.setAttribute('aria-hidden', 'true');
    control.append(icon);
  }
  control.append(label);
  item.append(control);
  return item;
}

function renderAttachments(frameId, pending) {
  const files = pending ? [] : attachmentDrafts.get(frameId) ?? [];
  const list = ui['attachment-list'];
  if (list.frameId !== frameId || list.files !== files || list.busy !== busy) {
    list.frameId = frameId;
    list.files = files;
    list.busy = busy;
    list.replaceChildren(...files.map(entry => {
      const item = attachmentChip(entry, frameId);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'attachment-remove';
      remove.textContent = '×';
      remove.setAttribute('aria-label', entry.name + ' 제거');
      remove.disabled = busy;
      remove.addEventListener('click', () => {
        if (entry.preview) URL.revokeObjectURL(entry.preview);
        attachmentDrafts.set(frameId, files.filter(file => file !== entry));
        attachmentNotices.delete(frameId);
        renderComposer();
        ui.attach.focus({ preventScroll: true });
      });
      item.append(remove);
      return item;
    }));
  }
  list.hidden = !files.length;
  const notice = attachmentNotices.get(frameId);
  ui['attachment-notice'].textContent = notice ?? '';
  ui['attachment-notice'].hidden = !notice;
  ui.attach.disabled = busy || !frameId;
}

ui['attach-files'].accept = attachmentAccept;
ui.attach.addEventListener('click', () => ui['attach-files'].click());
ui['attach-files'].addEventListener('change', () => {
  const picked = [...ui['attach-files'].files];
  ui['attach-files'].value = '';
  const frameId = dialogueTarget();
  if (!frameId || busy || !picked.length) return;
  const previous = attachmentDrafts.get(frameId) ?? [];
  const files = picked.filter(file => !previous.some(({ file: entry }) =>
    entry.name === file.name && entry.size === file.size && entry.lastModified === file.lastModified));
  let notice = '';
  if (previous.length + files.length > attachmentLimit) notice = '파일은 최대 4개까지 첨부해 주세요.';
  else if (previous.reduce((bytes, { file }) => bytes + file.size, 0) + files.reduce((bytes, file) => bytes + file.size, 0) > attachmentBytes) {
    notice = '첨부 파일의 합계는 8MB까지입니다.';
  } else if (files.some(file => !file.size || !attachmentFormat(file.name))) {
    notice = 'PNG, JPG, WebP, PDF, Word, Excel 또는 텍스트 파일을 선택해 주세요.';
  } else {
    attachmentDrafts.set(frameId, [...previous, ...files.map(file => {
      const { kind } = attachmentFormat(file.name);
      return { file, kind, name: file.name, preview: kind === 'image' ? URL.createObjectURL(file) : '' };
    })]);
  }
  attachmentNotices.set(frameId, notice);
  renderComposer();
});

function encodeAttachment({ file, name }) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name, data: reader.result.split(',')[1] });
    reader.onerror = () => reject(new Error(name + '을 읽지 못했습니다. 파일을 다시 선택해 주세요.'));
    reader.readAsDataURL(file);
  });
}

async function openAttachmentPreview(entry, frameId, trigger) {
  const dialog = ui['attachment-preview'];
  const image = ui['attachment-preview-image'];
  const document = ui['attachment-preview-document'];
  const note = ui['attachment-preview-note'];
  const status = ui['attachment-preview-status'];
  const controller = new AbortController();
  const session = attachmentPreview = { controller, trigger };
  ui['attachment-preview-name'].textContent = entry.name;
  image.hidden = document.hidden = note.hidden = true;
  status.hidden = false;
  status.textContent = '미리보기를 불러오는 중입니다.';
  dialog.showModal();
  try {
    let result;
    if (entry.file && entry.kind === 'image') {
      result = { kind: 'image', blob: entry.file };
    } else {
      const body = entry.file ? { attachment: await encodeAttachment(entry) } : { frameId, previewId: entry.previewId };
      controller.signal.throwIfAborted();
      result = await request('/api/attachment-preview', body, controller.signal);
    }
    controller.signal.throwIfAborted();
    if (result.kind === 'image') {
      const blob = result.blob ?? new Blob([Uint8Array.from(atob(result.data), char => char.charCodeAt(0))], { type: result.mediaType });
      session.url = URL.createObjectURL(blob);
      image.src = session.url;
      image.alt = entry.name;
      await image.decode();
      controller.signal.throwIfAborted();
      image.hidden = false;
    } else {
      document.textContent = result.text;
      document.scrollTop = document.scrollLeft = 0;
      document.hidden = false;
      note.hidden = !result.truncated && !/\.(pdf|docx|xlsx)$/i.test(entry.name);
      note.textContent = result.truncated ? '문서에서 추출한 텍스트 일부를 표시합니다.' : '문서에서 추출한 텍스트입니다.';
    }
    status.hidden = true;
  } catch (error) {
    if (!controller.signal.aborted) status.textContent = entry.kind === 'image'
      ? '이미지 미리보기를 열지 못했습니다.' : error.message;
  }
}

ui['attachment-preview-close'].addEventListener('click', () => ui['attachment-preview'].close());
ui['attachment-preview'].addEventListener('close', () => {
  attachmentPreview?.controller.abort();
  if (attachmentPreview?.url) URL.revokeObjectURL(attachmentPreview.url);
  ui['attachment-preview-image'].removeAttribute('src');
  ui['attachment-preview-document'].textContent = '';
  const trigger = attachmentPreview?.trigger;
  (trigger?.isConnected ? trigger : ui.history).focus({ preventScroll: true });
  attachmentPreview = undefined;
});

function renderComposer() {
  const frameId = dialogueTarget();
  const frame = frames.get(frameId);
  renderAreaContext();
  const record = work(frameId);
  const { draft } = record;
  const confirmed = approved(frameId);
  const valid = currentDraft(frameId);
  const reviewing = Boolean(draft && reviewFrame === frameId);
  const pending = dialoguePending?.key === conversationKey(frameId) && dialoguePending;
  const feedback = dialogueFeedback.get(conversationKey(frameId));
  ui['ai-toggle'].textContent = reviewing ? '정책 검토' : 'AI 대화';
  ui['tab-ai'].textContent = screenEditing ? '화면 수정' : ui['ai-toggle'].textContent;
  ui['ai-toggle'].disabled = !frame;
  const send = ui['talk-send'];
  const action = pending ? '중지' : '보내기';
  send.toggleAttribute('data-stop', Boolean(pending));
  send.type = pending ? 'button' : 'submit';
  send.setAttribute('aria-label', action);
  send.title = action;
  send.disabled = pending ? pending.cancelling : busy || !ready || !frame || Boolean(openingAreaRequest) || (screenEditing
    ? !screenEditing.selected || !ui.message.value.trim()
    : !ui.message.value.trim() && !attachmentDrafts.get(frameId)?.length);
  renderAttachments(frameId, pending);
  ui.attach.hidden = Boolean(screenEditing);
  if (screenEditing) {
    ui['attachment-list'].hidden = true;
    ui['attachment-notice'].hidden = true;
  }
  ui.history.toggleAttribute('data-has-draft', Boolean(ui.message.value) || (!screenEditing && Boolean(attachmentDrafts.get(frameId)?.length)));
  renderComposerSuggestion(composerSuggestion());
  renderScreenEdit();
  ui['ai-progress'].hidden = !pending && !feedback;
  ui['ai-progress'].toggleAttribute('data-working', Boolean(pending && !pending.cancelError));
  ui['ai-progress'].classList.toggle('error', Boolean(pending?.cancelError || (feedback && !feedback.stopped)));
  ui['ai-progress'].textContent = feedback?.message || pending?.cancelError ||
    (pending?.cancelling ? '응답을 중지하고 있습니다.' :
      pending?.intent === 'propose' ? 'Gherkin 초안을 작성하고 있습니다.' :
        pending?.intent === 'design' ? 'Codex가 화면 시안을 만들고 있습니다.' : 'Codex가 답변하고 있습니다.');
  renderLatestResponse();
  ui['talk-propose'].hidden = Boolean(screenEditing || pending) || record.history.at(-1)?.draftReady !== true;
  ui['talk-propose'].disabled = busy || !ready || !frame;
  ui['talk-propose'].textContent = draft ? '수정 초안 작성' : 'Gherkin 초안 작성';
  const recommendation = policies.get(record.history.at(-1)?.recommendedPolicyId);
  ui['ai-recommendation'].hidden = Boolean(screenEditing || pending) || !recommendation;
  ui['ai-recommendation-title'].textContent = recommendation?.title ?? '';
  ui['panel-ai'].toggleAttribute('data-reviewing', reviewing);
  if ((!conversationActive() || reviewing) && ui['model-picker'].matches(':popover-open')) ui['model-picker'].hidePopover();
  ui['conversation-history'].hidden = ui.talk.hidden = reviewing;
  ui['ai-draft'].hidden = !reviewing;
  ui['open-ai-draft'].hidden = Boolean(screenEditing) || !draft;
  ui['open-ai-draft'].disabled = busy;
  ui['open-ai-draft'].textContent = confirmed ? '승인 원문 검토' : '초안 검토';
  const inspected = inspectionFor(frameId);
  const base = draft?.base ?? (record.previous ? { markdown: record.previous } : null);
  ui['ai-draft-title'].textContent = draft?.title ?? '';
  ui['ai-draft-version'].textContent = draft?.digest ? '원문 버전 ' + draft.digest.slice(0, 8) : '';
  ui['ai-draft-source'].textContent = inspected?.source ?? (confirmed || !valid ? draft?.source ?? '' : '');
  ui['ai-draft-status'].textContent = confirmed ? 'Gherkin 승인됨' : valid ? 'Gherkin 초안' : '제품 버전 변경';
  ui['ai-draft-base'].hidden = !base;
  ui['ai-draft-base-title'].textContent = base?.title ? '수정 기준 · ' + base.title : '직전 원문';
  ui['ai-draft-base-source'].textContent = base?.markdown ?? '';
  const before = new Set(base?.markdown.split(/\r?\n/).map(line => line.trim().replace(/^-\s+/, '')) ?? []);
  ui['ai-draft-diff'].textContent = draft?.source.split('\n').map(line => line.trim())
    .filter(line => /^(조건|만일|그러면|그리고) /.test(line) && !before.has(line))
    .map(line => '+ ' + line).join('\n') || '검수 단계의 문구가 같습니다.';
  for (const mode of ['changes', 'source', 'preview']) {
    ui['ai-show-' + mode].setAttribute('aria-pressed', String(mode === reviewMode));
  }
  ui['ai-draft-changes'].hidden = reviewMode !== 'changes';
  const sourceSelected = reviewMode === 'source';
  const sourceUnavailable = valid && !confirmed && !inspected;
  const failure = inspectionFailure?.frameId === frameId && inspectionFailure;
  const sourceFailed = failure?.digest === draft?.digest && failure?.revision === state.revision;
  ui['ai-draft-source'].hidden = !sourceSelected || sourceUnavailable;
  ui['ai-source-feedback'].hidden = !reviewing || !sourceSelected || !sourceUnavailable;
  ui['ai-source-message'].textContent = sourceFailed ? failure.message
    : busy ? 'Gherkin 원문을 불러오는 중입니다.' : '승인할 Gherkin 원문을 불러오세요.';
  ui['retry-ai-source'].hidden = busy;
  const canExpandSource = conversationActive() && reviewing && sourceSelected && !sourceUnavailable && ui['ai-draft-source'].textContent;
  ui['ai-source-expand'].hidden = !canExpandSource;
  if (!canExpandSource && workspace.hasAttribute('data-source-focus')) setSourceFocus(false);
  ui['ai-preview-actions'].hidden = reviewMode !== 'preview';
  const baseRule = policies.get(draft?.base?.id);
  const nearby = [frameId, ...(referenceFrames.get(frameId) ?? [])];
  const baseScenario = baseRule?.scenarios.find(candidate => nearby.includes(candidate.frameId)) ?? baseRule?.scenarios[0];
  ui['ai-run-base'].hidden = !baseScenario;
  ui['ai-run-base'].dataset.scenario = baseScenario?.id ?? '';
  ui['ai-run-base'].dataset.frameId = baseScenario?.frameId ?? '';
  ui['ai-revise'].disabled = busy || !frame;
  ui['ai-send-development-request'].hidden = !confirmed;
  ui['ai-send-development-request'].disabled = busy;
  ui['ai-approve'].hidden = !valid || confirmed;
  ui['ai-approve'].disabled = busy || !inspected;
  ui['ai-approval-hint'].hidden = !valid || confirmed || Boolean(inspected);
  ui['ai-approval-hint'].textContent = sourceFailed
    ? '원문을 다시 불러온 뒤 승인하세요.' : '승인하려면 Gherkin 원문을 먼저 여세요.';
  const revisionBase = revisionBases.get(frameId);
  ui['revision-base'].hidden = Boolean(screenEditing) || !revisionBase;
  ui['revision-base-name'].textContent = revisionBase?.title ?? '';
}

function setDraftReview(open) {
  if (open) saveHistoryPosition();
  const frameId = dialogueTarget();
  reviewFrame = open ? frameId : undefined;
  updatePanelHeading();
  renderComposer();
  if (open) ui['ai-draft-title'].focus({ preventScroll: true });
  else restoreHistoryPosition();
}

function setSourceFocus(expanded) {
  workspace.toggleAttribute('data-source-focus', expanded);
  ui['ai-source-expand'].setAttribute('aria-expanded', String(expanded));
  ui['ai-source-expand'].textContent = expanded ? '캔버스와 함께 보기' : '원문 확대';
}

function activePolicy(id) {
  const record = work(id);
  const accepted = approved(id) ? record.draft : record.active?.draft;
  if (accepted) return { id: 'workspace:approved', title: accepted.title, markdown: accepted.source, scenarios: [] };
}

function inspectionFor(id = policyTarget()) {
  if (inspection && inspection.frameId === id && inspection.revision === state.revision &&
      inspection.digest === work(id).draft?.digest) return inspection;
}

function renderContext() {
  const id = dialogueTarget();
  const refs = referenceFrames.get(id) ?? [];
  ui['work-context'].hidden = !conversationActive() || !id;
  const title = frames.get(id)?.title ?? '';
  ui['ai-target-name'].textContent = title;
  ui['conversation-target'].textContent = title;
  ui['conversation-target'].title = title;
  ui['selection-actions'].hidden = selected === id || !selected;
  ui['other-selection'].textContent = frames.get(selected)?.title ?? '';
  ui['add-reference'].disabled = refs.includes(selected) || refs.length >= 5;
  ui['switch-target'].disabled = busy;
  ui['reference-list'].replaceChildren(...refs.map(ref => {
    const name = frames.get(ref).title;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name + ' ×';
    button.setAttribute('aria-label', name + ' 참고 제거');
    button.addEventListener('click', () => {
      referenceFrames.set(id, refs.filter(item => item !== ref));
      renderWork();
    });
    return button;
  }));
  boardAction('workspace:context', { target: conversationActive() ? id : null, references: conversationActive() ? refs : [] });
}

function policySummary(policy) {
  return policy?.markdown.split(/\r?\n/).find(line => line.trim() && !/^[#`@-]/.test(line)) || '';
}

function setPolicy(id) {
  if (policyId !== id) ui['policy-raw'].open = true;
  policyId = id;
  const policy = framePolicies(policyTarget()).find(value => value.id === id) ??
    (id === 'workspace:approved' ? activePolicy(policyTarget()) : undefined);
  ui['policy-read'].hidden = !policy;
  ui['policy-doc-title'].textContent = policy?.title || '';
  ui['policy-doc'].textContent = policy?.markdown || '';
  ui['policy-raw-title'].textContent = 'Gherkin 원문';
  ui['policy-doc-source'].hidden = !policy?.source;
  ui['policy-doc-source'].textContent = policy?.source ?? '';
  ui['revise-policy'].disabled = !policy || busy;
  const scenarios = policy?.scenarios ?? [];
  ui['policy-scenarios'].hidden = !scenarios.length;
  ui['policy-scenarios'].replaceChildren(...scenarios.map(scenario => {
    const action = document.createElement('button');
    action.type = 'button';
    action.className = 'secondary';
    action.textContent = '실행 · ' + scenario.title;
    action.addEventListener('click', () => {
      openTab('prototype');
      ui.scenario.value = scenario.id;
      renderPrototype();
      runExample(scenario.id);
    });
    return action;
  }));
  for (const choice of ui['linked-policies'].querySelectorAll('button')) {
    choice.setAttribute('aria-pressed', String(choice.dataset.policyId === id));
  }
  syncSource();
}

function renderCandidates() {
  const targetId = policyTarget();
  const attached = new Set(framePolicies(targetId).map(policy => policy.id));
  const related = new Set([targetId, ...(referenceFrames.get(targetId) ?? [])].flatMap(id => frames.get(id)?.policyIds ?? []));
  const surface = frames.get(targetId)?.surface;
  const matchingSurface = new Set([...frames.values()].filter(frame => frame.surface === surface).flatMap(frame => frame.policyIds));
  const recommended = work().history.at(-1)?.recommendedPolicyId;
  const search = ui['policy-search'].value.trim().normalize('NFC').toLowerCase();
  const score = policy => (policy.id === recommended ? 4 : related.has(policy.id) ? 3 : matchingSurface.has(policy.id) ? 2 : 0);
  const results = [...policies.values()].filter(policy => !attached.has(policy.id) && (search ?
    (policy.title + ' ' + policy.markdown).normalize('NFC').toLowerCase().includes(search) : score(policy) > 0))
    .sort((left, right) => score(right) - score(left)).slice(0, search ? 20 : 4);
  ui['policy-matches'].replaceChildren(...results.map(policy => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = policy.title;
    button.setAttribute('aria-pressed', String(policy.id === candidateId));
    button.addEventListener('click', () => {
      if (candidateId !== policy.id) ui['candidate-raw'].open = false;
      candidateId = policy.id;
      renderCandidates();
    });
    return button;
  }));
  const policy = policies.get(candidateId);
  ui['policy-no-matches'].hidden = Boolean(results.length || policy);
  ui['candidate-detail'].hidden = !policy || attached.has(candidateId);
  ui['candidate-title'].textContent = policy?.title ?? '';
  ui['candidate-intro'].textContent = policySummary(policy);
  ui['candidate-source'].textContent = policy?.markdown ?? '';
  ui['link-existing'].disabled = busy || !policy || !targetId;
}

function renderProposals(id) {
  const items = proposals.filter(item => item.frameId === id);
  ui.proposals.hidden = !items.length;
  ui['proposal-list'].replaceChildren(...items.map(item => {
    const row = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = '검토 초안 · ' + item.input.title;
    const meta = document.createElement('p');
    meta.className = 'screen-notes';
    meta.textContent = '리비전 ' + item.source.commit.slice(0, 8) + (item.source.captureSha256 ? ' · 캡처 ' + item.source.captureSha256.slice(0, 8) : '') +
      ' · 근거 ' + item.evidence.map(entry => entry.path).join(', ');
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = '편집기로 가져오기';
    button.disabled = busy || Boolean(work(id).draft) || editingFrame === id;
    button.title = button.disabled ? '이 화면에 진행 중인 초안이 있어 가져오지 않습니다.' : '';
    button.addEventListener('click', () => {
      if (work(id).draft || editingFrame === id) return;
      for (const field of ui['policy-editor'].querySelectorAll('input')) field.value = item.input[field.name] ?? '';
      editingFrame = id;
      openTab('policy');
      renderWork();
    });
    row.append(title, meta, button);
    return row;
  }));
}

function renderPolicy() {
  const id = selected;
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
  setPolicy(links.find(rule => rule.id === policyId)?.id ?? accepted?.id ?? links[0]?.id);
  if (ui['policy-discovery'].open) renderCandidates();
}

function prototypeScenarios() {
  return (frames.get(selected)?.policies ?? []).flatMap(rule =>
    rule.scenarios.map(scenario => ({ ...scenario, policyId: rule.id, policyTitle: rule.title })));
}

function renderPm() {
  const visible = Boolean(pmReview && selected === pmReview.frameId);
  ui['pm-review'].hidden = !visible;
  ui['screen-overview'].toggleAttribute('data-pm-overview', visible);
  ui['tab-screen'].textContent = visible ? '검토' : '화면';
  if (!visible) return;
  const mode = pmSession?.mode;
  const step = pmSession?.step;
  const running = Boolean(mode && mode !== 'compare');
  const comparison = mode === 'compare';
  const after = comparison && pmSession.version === 'after';
  ui['pm-build-label'].textContent = after ? '비교용 시안 · 아래 여백 ' + frameEditor.spacing[pmReview.comparison] + 'px' : '현재 기준 화면';
  ui['pm-build-version'].textContent = pmReview.commit.slice(0, 8);
  ui['pm-run'].textContent = running ? '다시 실행' : '시나리오 실행';
  ui['pm-close-run'].hidden = !running;
  ui['pm-run-progress'].hidden = !running;
  ui['pm-run-status'].textContent = {
    loading: '검토 화면을 불러오는 중입니다.',
    ready: mode === 'no-reply' ? '답변이 없는 상황입니다. 메시지를 보내 보세요.' : '캔버스에서 메시지를 입력하고 보내기를 누르세요.',
    sent: '말풍선이 표시됐습니다. 답변을 기다립니다.',
    answered: '이 합성 대화에서 표시 순서를 확인했습니다.',
    missing: '이 실행에서 같은 대화의 답변을 확인하지 못했습니다.',
    unavailable: '현재 화면 빌드에서 시나리오를 열지 못했습니다.',
  }[step] ?? '';
  const messageShown = ['sent', 'answered', 'missing'].includes(step);
  ui['pm-message-step'].textContent = messageShown ? '표시 확인' : '대기';
  ui['pm-message-step'].dataset.state = messageShown ? 'passed' : '';
  ui['pm-answer-step'].textContent = step === 'answered' ? '표시 확인' : step === 'missing' ? '미확인' : '대기';
  ui['pm-answer-step'].dataset.state = step === 'answered' ? 'passed' : step === 'missing' ? 'missing' : '';
  ui['pm-compare'].hidden = comparison && step !== 'unavailable';
  ui['pm-compare-controls'].hidden = !comparison;
  for (const version of ['before', 'after']) {
    ui['pm-' + version].disabled = step !== 'ready';
    ui['pm-' + version].setAttribute('aria-pressed', String(version === (after ? 'after' : 'before')));
  }
}

function renderPrototype() {
  const scenarios = prototypeScenarios();
  const scenario = scenarios.find(item => item.id === ui.scenario.value);
  const approvedRun = approved(selected) && work(selected).draft.manifest.interaction === 'send-and-complete';
  const running = activeExample?.frameId === selected && Boolean(scenario);
  const designChoices = frameEditors.filter(editor => {
    if (editor.frameId !== selected) return false;
    const edit = screenEditWork(editor);
    return Boolean(edit?.preview ?? edit?.applied);
  });
  const designEditor = designChoices.find(editor => editor.designRevision === designPreviewRevision) ?? designChoices[0];
  const design = designEditor && screenEditWork(designEditor);
  const designSpacing = design?.preview ?? design?.applied;
  const hasDesign = Boolean(designSpacing);
  const designOpen = hasDesign && activeDesign === designEditor.designRevision;
  const count = scenarios.length + designChoices.length;
  const registered = reviewPrototypeFor(selected);
  ui['prototype-options'].hidden = !scenario;
  ui['prototype-empty'].hidden = Boolean(scenario || approvedRun || hasDesign || registered);
  ui['review-prototype'].hidden = !registered;
  ui['policy-prototype'].hidden = !registered;
  ui['review-prototype-label'].textContent = registered?.label ?? '';
  ui['review-prototype-status'].textContent = approved(selected) ? '승인된 정책과 일치' : '현재 초안과 일치';
  ui['review-prototype-detail'].textContent = registered ? 'Gherkin 지문 ' + registered.digest.slice(0, 8) + ' · ' + new URL(registered.url).origin : '';
  ui['open-review-prototype'].disabled = !registered;
  ui['approved-prototype'].hidden = !approvedRun;
  ui['design-prototype'].hidden = !hasDesign;
  const areaPicker = ui['design-preview-area'];
  areaPicker.hidden = designChoices.length < 2;
  areaPicker.replaceChildren(...designChoices.map(editor => new Option(editor.label, editor.designRevision)));
  areaPicker.value = designEditor?.designRevision ?? '';
  ui['design-preview-status'].textContent = design?.preview ? '수정 시안' : '적용됨';
  ui['design-preview-description'].textContent = hasDesign
    ? designEditor.label + ' · ' + designPropertyLabel(designEditor.property) + ' ' + designEditor.spacing[designSpacing] + 'px' : '';
  ui['view-design'].hidden = designOpen;
  ui['close-design'].hidden = !designOpen;
  ui['view-design'].disabled = busy;
  ui.scenario.hidden = ui['scenario-label'].hidden = scenarios.length < 2;
  ui['scenario-name'].hidden = scenarios.length !== 1;
  ui['scenario-name'].textContent = scenario?.title ?? '';
  ui['prototype-policy-name'].textContent = scenario?.policyTitle ?? '';
  ui['prototype-running'].hidden = !running;
  ui['close-example'].hidden = !running;
  ui['run-example'].hidden = running && activeExample.scenario === scenario.id;
  ui['run-example'].disabled = busy || !scenario;
  ui.review.disabled = busy;
  const handoffReviewable = selected === handoffFrameId && approved(selected);
  ui['handoff-review'].hidden = !handoffReviewable;
  ui['handoff-review-open'].disabled = busy;
  const reviewRecord = handoffReviewable ? work(selected).handoffReview : undefined;
  ui['handoff-review-record'].hidden = !reviewRecord;
  ui['handoff-review-record'].textContent = reviewRecord
    ? '검수 통과 · ' + formatReviewTime(reviewRecord.at) +
      (reviewRecord.observed ? ' · ' + reviewRecord.observed : '')
    : '';
  ui['overview-prototype-status'].textContent = hasDesign ? 'AI 시안 포함' : scenarios.length ? scenarios.length + '개 시나리오' : approvedRun ? '검수 가능' : registered ? '등록된 시안' : '미등록';
  ui['overview-prototype-status'].toggleAttribute('data-available', Boolean(count || approvedRun || registered));
  ui['overview-prototype-summary'].textContent = hasDesign ? (scenarios.length ? '저장된 화면 시안과 검수 시나리오를 실행합니다.' : '저장된 화면 시안을 실행합니다.') :
    scenarios.length === 1 ? scenarios[0].title :
    scenarios.length ? '화면에서 시나리오를 실행해 동작을 확인합니다.' :
    approvedRun ? '승인한 정책의 동작을 확인하고 결과를 기록합니다.' :
    registered ? '개발자가 등록한 로컬 시안을 새 탭에서 직접 엽니다.' : '등록된 실행 시나리오가 없습니다.';
  ui['open-prototype'].hidden = !count && !approvedRun && !registered;
}

function renderFrame() {
  const frame = frames.get(selected);
  if (!frame) return;
  updatePanelHeading();
  ui['screen-notes'].textContent = frame.notes;
  ui['screen-size'].textContent = frame.gap ? '캡처 공백 · ' + frame.gap : frame.width + ' × ' + frame.height;
  ui['screen-version'].textContent = (frame.commit || project.commit).slice(0, 9);
  ui['screen-design-system'].textContent = projectDesign ? projectDesign.label + ' · ' + projectDesign.version : '연결된 디자인 시스템 없음';
  const designFrames = (frame.designRefs ?? []).map(id => frames.get(id)).filter(Boolean);
  ui['design-links'].hidden = !designFrames.length;
  ui['design-link-list'].replaceChildren(...designFrames.map(design => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = design.title;
    button.addEventListener('click', () => boardAction('workspace:show-screen', { id: design.id }));
    return button;
  }));
  ui.scenario.replaceChildren(...prototypeScenarios().map(item => new Option(item.title, item.id)));
  renderPm();
  if (conversationActive()) renderHistory();
  renderWork();
}

function renderWork() {
  const id = policyTarget();
  const frame = frames.get(id);
  const record = work();
  const draft = record.draft;
  const valid = currentDraft();
  const editing = Boolean(frame && editingFrame === id);
  const confirmed = approved();
  const tested = confirmed && record.review?.digest === draft.digest;
  const inspected = inspectionFor();
  const selectedWork = work(selected);
  const selectedRules = framePolicies(selected);
  const accepted = activePolicy(selected);
  const policyCount = selectedRules.length + Number(Boolean(accepted));
  ui['screen-overview'].hidden = !selected;
  ui['properties-toggle'].disabled = !selected;
  ui['overview-policy-status'].textContent = policyCount ? policyCount + '개 연결' : selectedWork.draft ? '초안' : '미연결';
  ui['overview-policy-status'].toggleAttribute('data-available', Boolean(policyCount));
  ui['overview-policy-summary'].textContent = accepted?.title ?? selectedRules[0]?.title ?? selectedWork.draft?.title ??
    '이 화면에 적용할 정책을 작성하거나 기존 정책을 연결합니다.';
  ui['open-policy'].textContent = policyCount ? '정책 보기' : selectedWork.draft ? '정책 초안 보기' : '정책 만들기';
  ui['edit-screen'].hidden = !frameEditor || selected !== frameEditor.frameId;
  ui['edit-screen'].disabled = busy;
  ui['edit-screen'].setAttribute('aria-pressed', String(Boolean(screenEditing)));
  ui['no-linked-policy'].hidden = Boolean(framePolicies(id).length || activePolicy(id) || editing);
  ui['policy-editor'].hidden = !editing;
  ui['save-policy-draft'].disabled = busy;
  ui['edit-policy-draft'].hidden = !draft?.input || confirmed || editing;
  ui['write-with-ai'].disabled = !frame;
  ui['write-manually'].disabled = !frame || busy;
  renderContext();
  if (tab === 'policy') renderPolicy();
  renderPrototype();
  renderComposer();
  ui['draft-content'].hidden = !draft || editing;
  sourceBaseHidden = !inspected && !confirmed && valid;
  ui.source.textContent = inspected?.source ?? (confirmed || !valid ? draft?.source ?? '' : '');
  syncSource();
  ui['read-draft'].hidden = !valid || confirmed || Boolean(inspected);
  ui['read-draft'].disabled = busy;
  ui['policy-status'].textContent = tested ? '검수 통과' : confirmed ? '승인됨' : valid ? '초안' : '제품 버전 변경';
  ui.previous.hidden = !record.previous;
  ui['previous-source'].textContent = record.previous || '';
  ui['review-note'].textContent = changedReviewLink(id) ? '검수 링크의 초안이 바뀌었습니다. 새 검수 링크를 열어 주세요.' :
    tested ? '같은 대화의 질문과 최종 답변을 확인했습니다.' :
    draft && !valid ? '화면 빌드가 변경됐습니다. 현재 정책을 다시 검토해 주세요.' : '';
  const historyLink = ui['review-history'];
  historyLink.hidden = !(record.approved || record.active?.approved || record.approvalHistory?.length);
  historyLink.href = '/p/' + (projectPath.split('/')[2] || 'unad-agent') + '/settings#project-approvals';
  ui.approve.hidden = !valid || confirmed || editing;
  ui.approve.disabled = busy || !inspected || changedReviewLink(id);
  ui['send-development-request'].hidden = !confirmed;
  ui['send-development-request'].disabled = busy;
  ui['download-request'].hidden = !confirmed;
  ui['download-request'].disabled = busy;
  ui['handoff-request'].hidden = !confirmed || id !== handoffFrameId;
  ui['handoff-request'].disabled = busy;
  ui['spec-components'].replaceChildren();
  const specifications = new Map((project?.components ?? []).filter(entry => entry.frames.includes(selected))
    .map(entry => [entry.title, entry.catalog]));
  if (frames.get(selected)?.component) specifications.set('제품 컴포넌트', frames.get(selected).component);
  if (draft?.manifest?.token) {
    if (![...specifications.values()].includes(draft.manifest.component)) specifications.set('공용 컴포넌트', draft.manifest.component);
    specifications.set('디자인 토큰', draft.manifest.token);
  }
  ui.components.hidden = !specifications.size;
  for (const [label, value] of specifications) {
    const row = document.createElement('div');
    const key = document.createElement('dt');
    const detail = document.createElement('dd');
    key.textContent = label;
    detail.textContent = value;
    row.append(key, detail);
    ui['spec-components'].append(row);
  }
  boardAction('workspace:state', { tags: Object.fromEntries(Object.entries(state.screens)
    .filter(([, item]) => item.draft || item.links?.length).map(([id, item]) => [id, approved(id) ?
      (item.review?.digest === item.draft.digest ? '검수 통과' : '정책 승인') :
      item.active || framePolicies(id).length ? '정책 연결' : '정책 초안'])) });
}

async function perform(text, action) {
  if (busy) return;
  busy = true;
  notice(text, false, true);
  renderWork();
  try { await action(); }
  catch (error) { notice(error.message, true); }
  finally { busy = false; renderWork(); recordReview(); }
}

function selectModel(option, fallback = '모델 연결 필요') {
  const label = option?.textContent ?? fallback;
  ui.model.value = option?.value ?? '';
  ui['model-label'].textContent = label;
  ui.model.setAttribute('aria-label', '모델 선택 · ' + label);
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
      ready: 'Codex 연결됨', 'signed-out': 'Codex 로그인 필요', 'not-installed': 'Codex 설치 필요',
      'unsupported-account': 'ChatGPT 구독 로그인 필요', empty: '모델 없음', unavailable: 'Codex 연결 확인 필요',
    };
    ready = data.status === 'ready' && data.models.length > 0;
    const prior = localStorage.getItem('policy-canvas.model');
    const preferred = data.models.find(item => item.id === prior) || data.models.find(item => item.default) || data.models[0];
    const options = ready ? data.models.map(model => {
      const button = document.createElement('button');
      button.type = 'button';
      button.value = model.id;
      button.textContent = model.label;
      return button;
    }) : [];
    ui['model-options'].replaceChildren(...options);
    const status = statuses[data.status] || '모델 연결 필요';
    ui['model-status'].textContent = ready ? '' : status;
    ui['model-status'].hidden = ready;
    selectModel(options.find(option => option.value === preferred?.id), status);
    renderWork();
  } finally { ui.refresh.disabled = false; }
}

ui.refresh.addEventListener('click', () => loadModels(true).catch(error => notice(error.message, true)));
ui['model-options'].addEventListener('click', event => {
  const option = event.target.closest('button');
  if (!option) return;
  selectModel(option);
  localStorage.setItem('policy-canvas.model', option.value);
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
  messageDrafts.set(conversationKey(), ui.message.value);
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
  if (!dialoguePending && !ui['talk-send'].disabled) ui.talk.requestSubmit(ui['talk-send']);
});
ui['screens-toggle'].addEventListener('click', () => boardAction('workspace:screens'));
ui['zoom-out'].addEventListener('click', () => boardAction('workspace:zoom', { increment: -1 }));
ui['zoom-in'].addEventListener('click', () => boardAction('workspace:zoom', { increment: 1 }));
ui['fit-all'].addEventListener('click', () => boardAction('workspace:all'));
ui['fit-screen'].addEventListener('click', () => boardAction('workspace:focus'));
ui['properties-toggle'].addEventListener('click', () => {
  if (tab === 'ai') openTab('screen');
  else setProperties(!workspace.hasAttribute('data-properties'));
});
ui['properties-close'].addEventListener('click', () => {
  setProperties(false);
  ui[tab === 'ai' ? 'ai-toggle' : 'properties-toggle'].focus({ preventScroll: true });
});
function openDialogue() {
  openTab('ai');
  if (!ui.talk.hidden && !allowSpaceForSuggestion && !matchMedia('(pointer: coarse)').matches) {
    ui.message.focus({ preventScroll: true });
  }
}

ui['ai-toggle'].addEventListener('click', () => {
  if (ui['ai-toggle'].getAttribute('aria-expanded') !== 'true') return openDialogue();
  if (document.body.hasAttribute('data-compact')) setProperties(false);
  else openTab('screen', false);
});
function openEditor() {
  const frame = frames.get(policyTarget());
  if (!frame) return;
  if (editingFrame !== frame.id) {
    const input = work().draft?.input ?? { title: frame.title };
    for (const field of ui['policy-editor'].querySelectorAll('input')) field.value = input[field.name] ?? '';
    editingFrame = frame.id;
  }
  openTab('policy');
  renderWork();
  ui['policy-editor'].elements.namedItem('scenario').focus();
}

function openPolicyAction() {
  if (!selected) return;
  openTab('policy');
  ui['tab-policy'].focus({ preventScroll: true });
}

ui['open-policy'].addEventListener('click', openPolicyAction);
ui['open-prototype'].addEventListener('click', () => {
  openTab('prototype');
  ui['tab-prototype'].focus({ preventScroll: true });
});
ui['policy-open-prototype'].addEventListener('click', () => {
  openTab('prototype');
  (ui['open-review-prototype'].disabled ? ui['tab-prototype'] : ui['open-review-prototype']).focus({ preventScroll: true });
});
ui['open-review-prototype'].addEventListener('click', () => {
  const registered = reviewPrototypeFor(selected);
  if (!registered) return;
  // Explicit user action only: a separate top-level context, no opener, no referrer.
  const link = document.createElement('a');
  const params = new URLSearchParams({ screen: selected, draft: registered.digest });
  link.href = projectUrl('/open-review-prototype?' + params);
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.click();
});
ui.scenario.addEventListener('change', renderPrototype);
ui['show-prototype-policy'].addEventListener('click', () => {
  const scenario = prototypeScenarios().find(item => item.id === ui.scenario.value);
  if (!scenario) return;
  openPolicyAction();
  setPolicy(scenario.policyId);
});
ui['edit-policy-draft'].addEventListener('click', openEditor);
ui['write-manually'].addEventListener('click', openEditor);
ui['policy-discovery'].addEventListener('toggle', () => {
  if (ui['policy-discovery'].open) renderCandidates();
});
ui['policy-search'].addEventListener('input', () => {
  candidateId = undefined;
  renderCandidates();
});
ui['add-reference'].addEventListener('click', () => {
  const id = policyTarget();
  const refs = referenceFrames.get(id) ?? [];
  if (!selected || selected === id || refs.includes(selected) || refs.length >= 5) return;
  referenceFrames.set(id, [...refs, selected]);
  renderWork();
});
ui['switch-target'].addEventListener('click', () => {
  if (!selected || busy) return;
  saveHistoryPosition();
  target = selected;
  editingFrame = undefined;
  inspection = undefined;
  reviewFrame = undefined;
  reviewMode = 'changes';
  candidateId = undefined;
  setPolicy(undefined);
  ui['policy-search'].value = '';
  loadComposer();
  openTab(tab);
});
ui['ai-view-candidate'].addEventListener('click', () => {
  const frameId = dialogueTarget();
  const id = work(frameId).history.at(-1)?.recommendedPolicyId;
  if (!policies.has(id)) return;
  if (selected !== frameId) {
    select(frameId);
    boardAction('workspace:show-screen', { id: frameId });
  }
  if (framePolicies(frameId).some(policy => policy.id === id)) {
    openTab('policy');
    setPolicy(id);
    ui['policy-read'].scrollIntoView({ block: 'nearest' });
    return;
  }
  candidateId = id;
  ui['policy-discovery'].open = true;
  ui['candidate-raw'].open = false;
  openTab('policy');
  ui['candidate-detail'].scrollIntoView({ block: 'nearest' });
});
ui['link-existing'].addEventListener('click', () => {
  const frameId = policyTarget();
  const policy = policies.get(candidateId);
  if (!frameId || !policy) return;
  void perform('기존 정책을 연결하고 있습니다.', async () => {
    state = await request('/api/link-policy', { frameId, policyId: policy.id, digest: policy.digest });
    candidateId = undefined;
    setPolicy(policy.id);
    notice('이 화면에 기존 정책을 연결했습니다.');
  });
});
ui['revise-policy'].addEventListener('click', () => {
  const id = policyTarget();
  const base = framePolicies(id).find(policy => policy.id === policyId) ??
    (policyId === 'workspace:approved' ? activePolicy(id) : undefined);
  if (!base) return;
  revisionBases.set(id, base);
  target = id;
  reviewFrame = undefined;
  openTab('ai');
  messageGuide = '이 정책에서 바꿀 조건이나 기대 결과를 알려 주세요.';
  renderComposer();
  ui.message.focus({ preventScroll: true });
});
ui['clear-base'].addEventListener('click', () => {
  revisionBases.delete(dialogueTarget());
  renderComposer();
});
ui['cancel-policy-editor'].addEventListener('click', () => {
  editingFrame = undefined;
  renderWork();
});
ui['policy-editor'].addEventListener('submit', event => {
  event.preventDefault();
  const frameId = policyTarget();
  if (editingFrame !== frameId) return;
  const input = Object.fromEntries(new FormData(ui['policy-editor']));
  void perform('Gherkin 초안을 저장하고 있습니다.', async () => {
    state = await request('/api/draft', { frameId, input });
    if (editingFrame === frameId) editingFrame = undefined;
    notice('이 화면의 Gherkin 초안을 저장했습니다.');
  });
});
ui['write-with-ai'].addEventListener('click', () => {
  target = selected;
  reviewFrame = undefined;
  openTab('ai');
  ui.message.focus({ preventScroll: true });
});
for (const panel of panels) {
  ui['tab-' + panel].addEventListener('click', () => panel === 'ai' ? openDialogue() : openTab(panel));
}

function freeUpCanvas() {
  if (document.body.hasAttribute('data-compact') &&
      !matchMedia('(min-width: 900px) and (orientation: landscape) and (pointer: coarse)').matches) setProperties(false);
}

function runExample(scenario, id = selected) {
  if (!scenario || busy) return;
  freeUpCanvas();
  boardAction('workspace:example', { id, scenario });
  notice('선택한 프레임에서 프로토타입을 엽니다.');
}
ui['run-example'].addEventListener('click', () => runExample(ui.scenario.value));
ui['close-example'].addEventListener('click', () => boardAction('workspace:example-close', { id: selected }));
ui['view-design'].addEventListener('click', () => {
  freeUpCanvas();
  boardAction('workspace:design-open', { id: selected, designRevision: ui['design-preview-area'].value });
});
ui['design-preview-area'].addEventListener('change', () => {
  designPreviewRevision = ui['design-preview-area'].value;
  renderPrototype();
});
ui['close-design'].addEventListener('click', () => boardAction('workspace:design-close', { id: selected }));
function launchPm(mode) {
  if (!pmReview || selected !== pmReview.frameId) return;
  if (mode !== 'compare') freeUpCanvas();
  boardAction('workspace:pm-open', { id: selected, mode });
}
ui['pm-run'].addEventListener('click', () => launchPm(pmSession?.mode === 'no-reply' ? 'no-reply' : 'send'));
ui['pm-no-reply'].addEventListener('click', () => launchPm('no-reply'));
ui['pm-compare'].addEventListener('click', () => launchPm('compare'));
for (const id of ['pm-close-run', 'pm-close-compare']) {
  ui[id].addEventListener('click', () => boardAction('workspace:pm-close'));
}
for (const version of ['before', 'after']) {
  ui['pm-' + version].addEventListener('click', () => {
    if (pmSession?.mode !== 'compare' || pmSession.step !== 'ready') return;
    boardAction('workspace:pm-compare', { version, spacing: version === 'after' ? pmReview.comparison : null });
  });
}

function restoreDialogueDraft(key, draft) {
  if (!draft) return '';
  if (messageDrafts.get(key)) return draft;
  messageDrafts.set(key, draft);
  if (conversationKey() === key) ui.message.value = draft;
  return '';
}

async function stopDialogue() {
  const pending = dialoguePending;
  if (!pending || pending.cancelling || pending.key !== conversationKey()) return;
  pending.cancelling = true;
  pending.cancelError = '';
  renderComposer();
  if (!pending.requestStarted) {
    pending.cancelledBeforeRequest = true;
    return;
  }
  try {
    const { cancelled } = await request('/api/dialogue/cancel', { frameId: pending.frameId, dialogueId: pending.id });
    if (cancelled) return;
    pending.cancelError = '응답 중지를 확인하지 못했습니다. 다시 시도해 주세요.';
  } catch (error) {
    pending.cancelError = error.message;
  }
  if (dialoguePending === pending) {
    pending.cancelling = false;
    renderComposer();
  }
}

function sendDialogue(intent, areaRequest) {
  const frameId = dialogueTarget();
  const model = ui.model.value;
  const editing = intent === 'design';
  const editor = editing ? screenEditing?.editor : undefined;
  const composingMessage = intent !== 'propose';
  const key = conversationKey(frameId, editing);
  const current = () => conversationKey() === key && conversationActive();
  const draft = areaRequest?.text ?? (composingMessage ? ui.message.value : '');
  const text = draft.trim();
  const screenSelection = areaRequest?.area ?? areaForDialogue(frameId);
  const files = intent === 'chat' && !areaRequest ? attachmentDrafts.get(frameId) ?? [] : [];
  if (busy || openingAreaRequest || !ready || !frameId || (composingMessage && !text && !files.length) ||
      (editing && (!screenEditing?.selected || frameId !== editor?.frameId))) return;
  const dialogueId = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
  const pending = dialoguePending = { id: dialogueId, key, frameId, intent, text,
    createdAt: new Date().toISOString(), cancelling: false, attachments: files };
  dialogueFeedback.delete(key);
  if (!editing) attachmentNotices.delete(frameId);
  if (composingMessage) {
    if (areaRequest) areaDrafts.delete(areaDraftKey(areaRequest.area));
    else {
      messageDrafts.delete(key);
      ui.message.value = '';
    }
    unreadResponses.delete(key);
    historyPositions.set(key, null);
    renderHistory();
    if (areaRequest && current()) ui.history.focus({ preventScroll: true });
  } else saveHistoryPosition();
  void perform('', async () => {
    restoreHistoryPosition();
    try {
      const attachments = files.length ? await Promise.all(files.map(encodeAttachment)) : undefined;
      let result = { cancelled: true };
      if (!pending.cancelledBeforeRequest) {
        pending.requestStarted = true;
        const context = editor ? { artifact: editor.artifact, component: editor.component, designRevision: editor.designRevision } :
          { attachments, references: referenceFrames.get(frameId), basePolicyId: revisionBases.get(frameId)?.id };
        result = await request('/api/dialogue', { dialogueId, text, intent, model, frameId, screenSelection, ...context });
      }
      if (current()) saveHistoryPosition();
      if (result.cancelled) {
        const unrestoredText = restoreDialogueDraft(key, draft);
        dialogueFeedback.set(key, { message: '응답을 중지했습니다.', stopped: true, unrestoredText });
        return;
      }
      state = result;
      if (editing && current() && screenEditing) screenEditing.original = false;
      if (files.length) {
        attachmentDrafts.delete(frameId);
        for (const { preview } of files) if (preview) URL.revokeObjectURL(preview);
      }
      if (composingMessage && historyPositions.get(key) != null) unreadResponses.add(key);
      if (dialogueTarget() === frameId && intent === 'propose' && work(frameId).draft) {
        editingFrame = undefined;
        reviewMode = 'changes';
      }
    } catch (error) {
      if (current()) saveHistoryPosition();
      const unrestoredText = restoreDialogueDraft(key, draft);
      dialogueFeedback.set(key, { message: error.message, unrestoredText });
    } finally {
      dialoguePending = undefined;
      if (current()) {
        renderHistory();
        restoreHistoryPosition();
      }
    }
  });
}

ui.talk.addEventListener('submit', event => {
  event.preventDefault();
  sendDialogue(screenEditing ? 'design' : 'chat');
});
ui['talk-send'].addEventListener('click', () => {
  if (dialoguePending) void stopDialogue();
});
ui['talk-propose'].addEventListener('click', () => sendDialogue('propose'));
ui['open-ai-draft'].addEventListener('click', () => {
  reviewMode = 'changes';
  ui['ai-draft-body'].scrollTop = 0;
  setDraftReview(true);
});
ui['close-ai-draft'].addEventListener('click', () => {
  setDraftReview(false);
  ui['open-ai-draft'].focus({ preventScroll: true });
});
function inspectDraft(frameId, inReview = false) {
  const { draft } = work(frameId);
  if (busy || !draft || !currentDraft(frameId) || approved(frameId) || inspectionFor(frameId)) return;
  const revision = state.revision;
  inspectionFailure = undefined;
  void perform('', async () => {
    try {
      const viewed = await request('/api/inspect-draft', { frameId, digest: draft.digest });
      inspection = { ...viewed, frameId, revision, digest: draft.digest };
    } catch (error) {
      if (!inReview) throw error;
      const message = error instanceof TypeError ? '연결을 확인한 뒤 원문을 다시 불러오세요.' : error.message;
      inspectionFailure = { frameId, revision, digest: draft.digest, message };
    }
  });
}
ui['read-draft'].addEventListener('click', () => inspectDraft(policyTarget()));
ui['retry-ai-source'].addEventListener('click', () => inspectDraft(dialogueTarget(), true));
ui['ai-source-expand'].addEventListener('click', () => {
  if (portraitTouch.matches) setSourceFocus(!workspace.hasAttribute('data-source-focus'));
});
portraitTouch.addEventListener('change', () => {
  if (portraitTouch.matches || !workspace.hasAttribute('data-source-focus')) return;
  setSourceFocus(false);
  ui['ai-show-source'].focus({ preventScroll: true });
});
addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !workspace.hasAttribute('data-source-focus')) return;
  setSourceFocus(false);
  ui['ai-source-expand'].focus({ preventScroll: true });
});
for (const mode of ['changes', 'source', 'preview']) {
  ui['ai-show-' + mode].addEventListener('click', () => {
    reviewMode = mode;
    renderComposer();
    ui['ai-draft-body'].scrollTop = 0;
    if (mode === 'source') inspectDraft(dialogueTarget(), true);
  });
}
ui['ai-focus-target'].addEventListener('click', () => boardAction('workspace:show-screen', { id: dialogueTarget() }));
ui['ai-run-base'].addEventListener('click', () => {
  const { scenario, frameId } = ui['ai-run-base'].dataset;
  runExample(scenario, frameId);
});
ui['ai-revise'].addEventListener('click', () => {
  const id = dialogueTarget();
  const base = approved(id) ? activePolicy(id) : work(id).draft?.base;
  if (base) revisionBases.set(id, base);
  setDraftReview(false);
  messageGuide = '초안에서 수정할 부분을 적어 주세요.';
  renderComposer();
  ui.message.focus({ preventScroll: true });
});

function approveDraft(frameId) {
  const digest = work(frameId).draft?.digest;
  const viewed = inspectionFor(frameId);
  if (!digest || !viewed || changedReviewLink(frameId)) return;
  void perform('선택한 화면의 정책을 승인하고 있습니다.', async () => {
    state = await request('/api/approve', { digest, frameId, inspection: viewed.inspection });
    notice('이 화면에 승인한 Gherkin을 연결했습니다.');
  });
}

ui.approve.addEventListener('click', () => approveDraft(policyTarget()));
ui['ai-approve'].addEventListener('click', () => approveDraft(dialogueTarget()));

const developmentOutbox = ui['development-outbox'];
const developmentStatuses = {
  sent: '전송됨', queued: 'Codex 알림 전송', awaiting: '개발 승인 대기',
  approved: '개발 승인', declined: '반려', stale: '새 버전 필요',
};
let outboxRefresh;
let outboxSession;
async function refreshDevelopmentOutbox(session) {
  const list = ui['development-outbox-list'];
  const reading = () => list.contains(document.activeElement);
  try {
    if (reading()) return;
    const { requests } = await request('/api/development-outbox');
    if (outboxSession !== session || !developmentOutbox.open) return;
    if (reading()) return;
    ui['development-outbox-status'].textContent = requests.length ? '' : '보낸 개발지시서가 없습니다.';
    ui['development-outbox-status'].hidden = Boolean(requests.length);
    ui['development-outbox-list'].replaceChildren(...requests.map(item => {
      const row = document.createElement('li');
      const detail = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = item.title;
      const meta = document.createElement('small');
      meta.textContent = item.screen.title + ' · ' + formatReviewTime(item.sentAt) +
        (!item.current && item.status !== 'stale' ? ' · 이전 버전' : '');
      detail.append(title, meta);
      const status = document.createElement('span');
      status.className = 'badge';
      status.textContent = developmentStatuses[item.status] ?? item.status;
      row.append(detail, status);
      return row;
    }));
  } catch (error) {
    if (outboxSession !== session || !developmentOutbox.open) return;
    ui['development-outbox-status'].textContent = error.message;
    ui['development-outbox-status'].hidden = false;
  } finally {
    if (outboxSession === session && developmentOutbox.open) {
      outboxRefresh = setTimeout(() => refreshDevelopmentOutbox(session), 3000);
    }
  }
}
ui['open-development-outbox'].addEventListener('click', () => {
  ui['development-outbox-list'].replaceChildren();
  ui['development-outbox-status'].hidden = false;
  ui['development-outbox-status'].textContent = '전송 상태를 불러오고 있습니다.';
  developmentOutbox.showModal();
  outboxSession = {};
  void refreshDevelopmentOutbox(outboxSession);
});
ui['close-development-outbox'].addEventListener('click', () => developmentOutbox.close());
developmentOutbox.addEventListener('close', () => {
  clearTimeout(outboxRefresh);
  outboxSession = undefined;
  ui['open-development-outbox'].focus({ preventScroll: true });
});

const developmentDialog = ui['development-request-dialog'];
function developmentStatus(message, error = false) {
  const status = ui['development-request-status'];
  status.textContent = message;
  status.classList.toggle('error', error);
  status.hidden = !message;
}

function showDevelopmentReceipt(session, receipt) {
  session.receipt = receipt;
  ui['development-request-id'].textContent = receipt.id;
  ui['development-request-receipt-note'].textContent = session.codexEnabled
    ? '연결된 Codex 세션에 알립니다. 전송함에서 개발 승인 상태를 확인할 수 있습니다.'
    : '같은 캔버스에 연결된 코딩 에이전트에서 이 지시서를 열 수 있습니다.';
  ui['development-request-receipt'].hidden = false;
  ui['development-request-actions'].hidden = true;
  developmentStatus('');
  ui['development-request-copy'].focus({ preventScroll: true });
}

async function openDevelopmentRequest(frameId, trigger) {
  if (!approved(frameId)) return;
  const { digest } = work(frameId).draft;
  const session = developmentRequestSession = { frameId, digest, trigger };
  for (const id of ['facts', 'policy', 'receipt', 'actions']) ui['development-request-' + id].hidden = true;
  developmentStatus('개발지시서를 불러오고 있습니다.');
  developmentDialog.showModal();
  try {
    const { brief, version, codexEnabled, request: sent } = await request('/api/development-request-preview', { frameId, digest });
    if (developmentRequestSession !== session) return;
    Object.assign(session, { version, codexEnabled, projectId: brief.project.id });
    ui['development-request-project'].textContent = brief.project.name;
    ui['development-request-repository'].textContent = brief.repository ?? '미연결';
    ui['development-request-screen'].textContent = brief.screen.title;
    ui['development-request-build'].textContent = brief.build.commit?.slice(0, 12) || brief.build.artifact.slice(0, 12);
    ui['development-request-policy-title'].textContent = brief.title;
    ui['development-request-gherkin'].textContent = brief.gherkin;
    ui['development-request-facts'].hidden = false;
    ui['development-request-policy'].hidden = false;
    if (sent) showDevelopmentReceipt(session, sent);
    else {
      developmentStatus('');
      ui['development-request-actions'].hidden = false;
    }
  } catch (error) {
    if (developmentRequestSession === session) developmentStatus(error.message, true);
  }
}

ui['send-development-request'].addEventListener('click', event => openDevelopmentRequest(policyTarget(), event.currentTarget));
ui['ai-send-development-request'].addEventListener('click', event => openDevelopmentRequest(dialogueTarget(), event.currentTarget));
ui['development-request-close'].addEventListener('click', () => developmentDialog.close());
developmentDialog.addEventListener('cancel', event => {
  if (developmentRequestSession?.sending) event.preventDefault();
});
developmentDialog.addEventListener('close', () => {
  const trigger = developmentRequestSession?.trigger;
  developmentRequestSession = undefined;
  trigger?.focus({ preventScroll: true });
});
ui['development-request-send'].addEventListener('click', async () => {
  const session = developmentRequestSession;
  if (!session?.version || session.sending || session.receipt) return;
  const { frameId, digest, version } = session;
  session.sending = true;
  ui['development-request-send'].disabled = true;
  ui['development-request-close'].disabled = true;
  developmentStatus('프로젝트 수신함에 보내고 있습니다.');
  try {
    const result = await request('/api/development-request-send', { frameId, digest, version });
    state = result.state;
    showDevelopmentReceipt(session, result.request);
    renderWork();
  } catch (error) {
    developmentStatus(error.message, true);
    if (error.status === 409) ui['development-request-actions'].hidden = true;
  } finally {
    session.sending = false;
    ui['development-request-send'].disabled = false;
    ui['development-request-close'].disabled = false;
  }
});
ui['development-request-copy'].addEventListener('click', async () => {
  const session = developmentRequestSession;
  if (!session?.receipt) return;
  const prompt = 'Policy Canvas의 ' + session.projectId + ' 프로젝트에서 개발지시서 ' + session.receipt.id +
    (session.codexEnabled ? '의 개발 승인을 policy_canvas_confirm_development_request 도구로 요청해 주세요.' :
      '를 열고, 승인 정책과 화면 버전을 확인해 주세요.');
  try {
    await navigator.clipboard.writeText(prompt);
    if (developmentRequestSession === session) developmentStatus('에이전트에 붙여넣을 문구를 복사했습니다.');
  } catch {
    if (developmentRequestSession === session) developmentStatus('문구를 복사하지 못했습니다. 개발지시서 ID를 복사해 주세요.', true);
  }
});

ui['download-request'].addEventListener('click', () => {
  const frameId = policyTarget();
  const draft = work(frameId).draft;
  if (!draft || !approved(frameId)) return;
  void perform('승인된 개발 요청 파일을 만들고 있습니다.', async () => {
    const output = await request('/api/export-request', { digest: draft.digest, frameId });
    const url = URL.createObjectURL(new Blob([JSON.stringify(output, null, 2) + '\n'], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'development-request-' + frameId + '-' + draft.digest.slice(0, 8) + '.json';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notice('승인된 개발 요청 파일을 내려받았습니다.');
  });
});

function trustedGitHubUrl(value) {
  if (typeof value !== 'string' || !value) return;
  try {
    const url = new URL(value, location.href);
    if (url.protocol !== 'https:' || url.hostname !== 'github.com') return;
    return url.href;
  } catch { return; }
}

function formatReviewTime(value) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? reviewTimeFormat.format(date) : String(value ?? '');
}

function handoffStatus(message, error = false) {
  ui['handoff-status'].textContent = message;
  ui['handoff-status'].classList.toggle('error', error && Boolean(message));
  ui['handoff-status'].hidden = !message;
}

function loadHandoffPreview(session) {
  handoffStatus('개발 요청 내용을 확인하고 있습니다.');
  void perform('', async () => {
    try {
      session.preview = await request('/api/handoff-preview', { frameId: session.frameId, digest: session.digest });
      if (handoffSession !== session) return;
      const preview = session.preview;
      ui['handoff-repository'].textContent = preview.repository ?? '';
      ui['handoff-screen'].textContent = [preview.screen?.title, preview.screen?.surface].filter(Boolean).join(' · ');
      ui['handoff-build'].textContent = [preview.build?.commit?.slice(0, 9), preview.build?.artifact].filter(Boolean).join(' · ');
      ui['handoff-design'].textContent = preview.design
        ? [preview.design.label, preview.design.version].filter(Boolean).join(' · ') : '연결된 디자인 시스템 없음';
      ui['handoff-review-note'].textContent = preview.review
        ? [formatReviewTime(preview.review.at), preview.review.observed].filter(Boolean).join(' · ') : '기록 없음';
      ui['handoff-policy-title'].textContent = preview.title ?? '';
      ui['handoff-gherkin'].textContent = preview.gherkin ?? '';
      ui['handoff-file-count'].textContent = preview.files?.length ? String(preview.files.length) + '개' : '';
      ui['handoff-files'].replaceChildren(...(preview.files ?? []).map(file => {
        const item = document.createElement('li');
        item.textContent = file;
        return item;
      }));
      ui['handoff-facts'].hidden = false;
      ui['handoff-policy'].hidden = false;
      ui['handoff-files-section'].hidden = !preview.files?.length;
      handoffStatus('');
      ui['handoff-confirm'].hidden = false;
    } catch (error) {
      if (handoffSession !== session) return;
      handoffStatus(error.message || '개발 요청 미리보기를 불러오지 못했습니다.', true);
      ui['handoff-retry'].hidden = false;
    }
  });
}

ui['handoff-request'].addEventListener('click', () => {
  const frameId = policyTarget();
  const digest = work(frameId).draft?.digest;
  if (busy || !digest || !approved(frameId)) return;
  const session = handoffSession = { frameId, digest, sending: false, trigger: ui['handoff-request'] };
  ui['handoff-status'].hidden = true;
  ui['handoff-facts'].hidden = true;
  ui['handoff-policy'].hidden = true;
  ui['handoff-files-section'].hidden = true;
  ui['handoff-result'].hidden = true;
  ui['handoff-confirm'].hidden = true;
  ui['handoff-confirm'].disabled = false;
  ui['handoff-confirm'].textContent = '개발 요청 확정';
  ui['handoff-retry'].hidden = true;
  ui['handoff-cancel'].hidden = false;
  ui['handoff-cancel'].disabled = false;
  ui['handoff-dialog'].showModal();
  ui['handoff-cancel'].focus({ preventScroll: true });
  loadHandoffPreview(session);
});

ui['handoff-retry'].addEventListener('click', () => {
  const session = handoffSession;
  if (!session || session.preview || busy) return;
  ui['handoff-retry'].hidden = true;
  loadHandoffPreview(session);
});

ui['handoff-confirm'].addEventListener('click', () => {
  const session = handoffSession;
  if (!session || busy) return;
  if (session.result) return ui['handoff-dialog'].close();
  if (!session.preview || session.sending) return;
  session.sending = true;
  ui['handoff-confirm'].disabled = true;
  ui['handoff-cancel'].disabled = true;
  ui['handoff-retry'].hidden = true;
  handoffStatus('개발 요청을 보내고 있습니다.');
  void perform('', async () => {
    try {
      session.result = await request('/api/handoff-submit',
        { frameId: session.frameId, digest: session.digest, id: session.preview.id });
      session.sending = false;
      if (handoffSession !== session) return;
      const result = session.result;
      const heading = document.createElement('p');
      heading.className = 'handoff-result-heading';
      heading.textContent = '개발 요청 #' + result.number + '을 보냈습니다.';
      ui['handoff-result'].replaceChildren(heading);
      if (result.commit) {
        const commit = document.createElement('p');
        commit.className = 'screen-notes';
        commit.textContent = '커밋 ' + String(result.commit).slice(0, 9);
        ui['handoff-result'].append(commit);
      }
      const links = document.createElement('p');
      links.className = 'handoff-result-links';
      for (const [label, value] of [['이슈 보기', result.url], ['폴더 보기', result.folderUrl]]) {
        if (!value) continue;
        const href = trustedGitHubUrl(value);
        const link = document.createElement(href ? 'a' : 'span');
        if (href) {
          link.href = href;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
        }
        link.textContent = label + (href ? '' : ' · ' + value);
        links.append(link);
      }
      if (links.childElementCount) ui['handoff-result'].append(links);
      ui['handoff-result'].hidden = false;
      ui['handoff-cancel'].hidden = true;
      ui['handoff-confirm'].disabled = false;
      ui['handoff-confirm'].textContent = '닫기';
      handoffStatus('');
      notice('개발 요청 #' + result.number + '을 보냈습니다.');
    } catch (error) {
      session.sending = false;
      if (handoffSession !== session) return;
      ui['handoff-confirm'].disabled = false;
      ui['handoff-cancel'].disabled = false;
      if (error.status === 409) {
        session.preview = undefined;
        ui['handoff-confirm'].hidden = true;
        ui['handoff-retry'].hidden = false;
      }
      handoffStatus(error.message || '개발 요청을 보내지 못했습니다.', true);
    }
  });
});

for (const id of ['handoff-dialog-close', 'handoff-cancel']) {
  ui[id].addEventListener('click', () => {
    if (handoffSession?.sending) return;
    ui['handoff-dialog'].close();
  });
}
ui['handoff-dialog'].addEventListener('cancel', event => {
  if (handoffSession?.sending) event.preventDefault();
});
ui['handoff-dialog'].addEventListener('close', () => {
  const trigger = handoffSession?.trigger;
  handoffSession = undefined;
  for (const id of ['handoff-repository', 'handoff-screen', 'handoff-build', 'handoff-design', 'handoff-review-note',
    'handoff-policy-title', 'handoff-gherkin', 'handoff-file-count']) ui[id].textContent = '';
  ui['handoff-files'].replaceChildren();
  ui['handoff-result'].replaceChildren();
  ui['handoff-result'].hidden = true;
  handoffStatus('');
  (trigger?.isConnected ? trigger : ui['handoff-request']).focus({ preventScroll: true });
});

function handoffReviewStatus(message, error = false) {
  ui['handoff-review-status'].textContent = message;
  ui['handoff-review-status'].classList.toggle('error', error && Boolean(message));
  ui['handoff-review-status'].hidden = !message;
}

function reviewFrameSource(frame) {
  return typeof frame === 'string' && /^\/[^/\\]/.test(frame) && !/\s/.test(frame) ? frame : '';
}

ui['handoff-review-open'].addEventListener('click', () => {
  const frameId = selected;
  const record = work(frameId);
  const digest = record.draft?.digest;
  if (busy || !digest || !approved(frameId)) return;
  const session = handoffReviewSession = { frameId, digest, sending: false, trigger: ui['handoff-review-open'] };
  ui['handoff-review-gherkin'].textContent = record.draft.source ?? '';
  ui['handoff-review-observed'].value = '';
  ui['handoff-review-frame'].hidden = true;
  ui['handoff-review-frame'].src = 'about:blank';
  ui['handoff-review-finish'].disabled = true;
  ui['handoff-review-cancel'].disabled = false;
  handoffReviewStatus('검수 프레임을 준비하고 있습니다.');
  ui['handoff-review-dialog'].showModal();
  ui['handoff-review-observed'].focus({ preventScroll: true });
  void perform('', async () => {
    try {
      const started = await request('/api/handoff-review-start', { frameId, digest });
      if (handoffReviewSession !== session) return;
      session.token = started.token;
      const source = reviewFrameSource(started.frame);
      if (!source) return handoffReviewStatus('검수 프레임 경로를 확인하지 못했습니다.', true);
      ui['handoff-review-frame'].src = source;
      ui['handoff-review-frame'].hidden = false;
      handoffReviewStatus('프레임에서 승인 정책의 동작을 확인한 뒤 관찰을 기록해 주세요.');
    } catch (error) {
      if (handoffReviewSession === session) handoffReviewStatus(error.message || '검수 프레임을 열지 못했습니다.', true);
    }
  });
});

ui['handoff-review-observed'].addEventListener('input', () => {
  ui['handoff-review-finish'].disabled = busy || Boolean(handoffReviewSession?.sending) ||
    !ui['handoff-review-observed'].value.trim();
});

ui['handoff-review-finish'].addEventListener('click', () => {
  const session = handoffReviewSession;
  const observed = ui['handoff-review-observed'].value.trim();
  if (!session?.token || session.sending || busy || !observed || observed.length > 400) return;
  session.sending = true;
  ui['handoff-review-finish'].disabled = true;
  ui['handoff-review-cancel'].disabled = true;
  handoffReviewStatus('검수 통과 기록을 저장하고 있습니다.');
  void perform('', async () => {
    try {
      state = await request('/api/handoff-review-finish',
        { frameId: session.frameId, digest: session.digest, token: session.token, observed });
      if (handoffReviewSession !== session) return;
      notice('프로토타입 검수 통과를 기록했습니다.');
      ui['handoff-review-dialog'].close();
    } catch (error) {
      session.sending = false;
      if (handoffReviewSession !== session) return;
      ui['handoff-review-finish'].disabled = false;
      ui['handoff-review-cancel'].disabled = false;
      handoffReviewStatus(error.message || '검수 기록을 저장하지 못했습니다.', true);
    }
  });
});

for (const id of ['handoff-review-dialog-close', 'handoff-review-cancel']) {
  ui[id].addEventListener('click', () => {
    if (handoffReviewSession?.sending) return;
    ui['handoff-review-dialog'].close();
  });
}
ui['handoff-review-dialog'].addEventListener('cancel', event => {
  if (handoffReviewSession?.sending) event.preventDefault();
});
ui['handoff-review-dialog'].addEventListener('close', () => {
  const trigger = handoffReviewSession?.trigger;
  handoffReviewSession = undefined;
  ui['handoff-review-frame'].src = 'about:blank';
  ui['handoff-review-frame'].hidden = true;
  ui['handoff-review-gherkin'].textContent = '';
  ui['handoff-review-observed'].value = '';
  ui['handoff-review-finish'].disabled = true;
  ui['handoff-review-cancel'].disabled = false;
  handoffReviewStatus('');
  (trigger?.isConnected ? trigger : ui['handoff-review-open']).focus({ preventScroll: true });
});

ui.review.addEventListener('click', () => {
  const frameId = selected;
  void perform('선택한 화면에서 검수를 준비하고 있습니다.', async () => {
    currentRun = await request('/api/run', { frameId });
    setProperties(false);
    boardAction('workspace:run', { run: currentRun, sample: work(frameId).draft.manifest.sample });
    notice('프레임에서 검수 문장을 보내고 응답을 완료해 주세요.');
  });
});

function recordReview() {
  if (busy || !reportedPass || reportedPass !== currentRun?.token) return;
  const { token, frameId } = currentRun;
  reportedPass = undefined;
  void perform('프레임의 검수 결과를 저장하고 있습니다.', async () => {
    state = await request('/api/review', { token, frameId });
    notice('프레임 검수 통과. 정책과 검수 결과를 저장했습니다.');
  });
}

function loadComposer() {
  ui.message.value = messageDrafts.get(conversationKey()) ?? '';
  messageGuide = screenEditing ? designPropertyLabel(screenEditing.editor.property) + ' 변경을 설명해 주세요.' : defaultMessageGuide;
}

function select(id) {
  if (!frames.has(id) || id === selected) return;
  selected = id;
  selectedArea = undefined;
  areaComposerOpen = false;
  pmSession = undefined;
  ui['pm-source-details'].open = false;
  policyId = undefined;
  candidateId = undefined;
  ui['policy-search'].value = '';
  ui['policy-discovery'].open = false;
  ui['screen-details'].open = false;
  for (const panel of ['screen', 'policy', 'prototype']) ui['panel-' + panel].firstElementChild.scrollTop = 0;
  workspace.setAttribute('data-policy-work', '');
  if (lastScreenKey) {
    try { localStorage.setItem(lastScreenKey, id); } catch { /* project stays usable without storage */ }
  }
  if (!target) loadComposer();
  renderFrame();
  if (pmReview?.frameId === selected && document.body.hasAttribute('data-compact')) {
    setProperties(true);
    requestAnimationFrame(() => { if (selected === id) boardAction('workspace:focus'); });
  }
  openBridgeFrame();
}

function openBridgeFrame() {
  if (boardVisible && selected && selected === areaInspectionFrame) {
    boardAction('workspace:pm-open', { id: selected, mode: 'inspect' });
  }
}

function compact(value) {
  document.body.toggleAttribute('data-compact', Boolean(value));
  if (!value) setProperties(false);
  else updatePanelControls();
}

board.addEventListener('load', () => boardAction('workspace:ping'));
addEventListener('message', event => {
  if (event.source !== board.contentWindow || event.origin !== location.origin) return;
  const item = event.data;
  switch (item?.type) {
    case 'board:ready':
      if (!Array.isArray(item.frames)) return;
      for (const frame of item.frames) frames.set(frame.id, frame);
      compact(item.compact);
      select(item.selected);
      if (reviewLinkScreen && !reviewLinkHandled) {
        reviewLinkHandled = true;
        if (selected === reviewLinkScreen) openTab('policy');
        else notice('검수 링크에서 지정한 화면을 찾지 못했습니다.', true, true);
      }
      ui.zoom.value = item.zoom || '—';
      break;
    case 'board:visible':
      clearTimeout(boardTimer);
      ui['frame-empty'].hidden = true;
      if (!boardVisible) {
        boardVisible = true;
        if (!reviewLinkScreen && openDialogueOnLoad && selected) openTab('ai');
        openBridgeFrame();
      }
      if (!verifiedDevice && location.hostname === 'canvas.reord.kr') {
        verifiedDevice = true;
        fetch('/_device/ready', { method: 'POST' }).catch(() => { verifiedDevice = false; });
      }
      break;
    case 'board:image-error':
      if (!ui['frame-empty'].hidden) canvasLoadError('첫 화면을 불러오지 못했습니다.');
      break;
    case 'board:compact': compact(item.compact); break;
    case 'board:zoom': ui.zoom.value = item.value; break;
    case 'board:selected': select(item.id); break;
    case 'board:area':
      if (item.frameId !== selected || !item.anchor?.cssPath || !item.section ||
          typeof item.label !== 'string' || !Number.isFinite(item.point?.x) || !Number.isFinite(item.point?.y) ||
          openingAreaRequest) break;
      selectedArea = { frameId: item.frameId, label: item.label, anchor: item.anchor, section: item.section,
        artifact: frames.get(item.frameId)?.artifact ?? project?.artifact };
      areaPoint = item.point;
      areaComposerOpen = true;
      areaMessage.value = areaDrafts.get(areaDraftKey(selectedArea)) ?? '';
      renderAreaContext();
      if (!areaComposer.hidden && !matchMedia('(pointer: coarse)').matches) areaMessage.focus({ preventScroll: true });
      break;
    case 'board:area-position':
      if (item.frameId === selectedArea?.frameId && Number.isFinite(item.point?.x) && Number.isFinite(item.point?.y)) {
        areaPoint = item.point;
        positionAreaComposer();
      }
      break;
    case 'board:area-closed':
      if (item.frameId === selectedArea?.frameId) {
        selectedArea = undefined;
        areaComposerOpen = false;
        renderAreaContext();
      }
      break;
    case 'board:example':
      activeExample = item.frameId ? { frameId: item.frameId, scenario: item.scenario } : undefined;
      if (!activeExample && document.activeElement === ui['close-example']) {
        renderPrototype();
        ui['run-example'].focus({ preventScroll: true });
      } else renderPrototype();
      break;
    case 'board:design':
      activeDesign = item.designRevision;
      renderPrototype();
      break;
    case 'board:design-unavailable':
      notice('현재 화면에서 수정 시안을 열지 못했습니다.', true);
      break;
    case 'board:pm-open':
      if (item.frameId !== selected || item.frameId !== pmReview?.frameId) break;
      pmSession = { mode: item.mode, step: 'loading', version: 'before' };
      renderPm();
      break;
    case 'board:pm-close':
      if (item.frameId !== selected || item.mode !== pmSession?.mode) break;
      pmSession = undefined;
      renderPm();
      break;
    case 'board:pm-step':
      if (item.frameId !== selected || item.mode !== pmSession?.mode) break;
      pmSession.step = item.step;
      renderPm();
      break;
    case 'board:pm-compared':
      if (item.frameId !== selected || pmSession?.mode !== 'compare') break;
      pmSession.version = item.version;
      renderPm();
      break;
    case 'board:edit-selected':
      if (item.designRevision && item.designRevision === screenEditing?.editor.designRevision &&
          item.component === screenEditing.editor.component) {
        screenEditing.selected = true;
        if (areaEditor(selectedArea) === screenEditing.editor) screenEditing.selection ??= selectedArea;
        const areaRequest = openingAreaRequest;
        openingAreaRequest = undefined;
        if (areaRequest) sendDialogue('design', areaRequest);
        renderComposer();
        if (!areaRequest && !matchMedia('(pointer: coarse)').matches) ui.message.focus({ preventScroll: true });
      }
      break;
    case 'board:edit-closed':
      if (item.designRevision && item.designRevision === screenEditing?.editor.designRevision) exitScreenEdit(false);
      break;
    case 'board:edit-unavailable':
      if (item.designRevision && item.designRevision === screenEditing?.editor.designRevision) {
        notice('선택 영역과 디자인 규칙이 현재 화면 빌드에서 일치하지 않습니다.', true);
      }
      break;
    case 'board:screens': ui['screens-toggle'].setAttribute('aria-expanded', String(item.open)); break;
    case 'board:closed-run':
      if (currentRun?.token === item.token) currentRun = undefined;
      break;
    case 'board:pass':
      if (currentRun?.token === item.token) {
        reportedPass = item.token;
        recordReview();
      }
      break;
  }
});

function canvasLoadError(message) {
  clearTimeout(boardTimer);
  ui['frame-message'].textContent = message;
  ui['frame-retry'].hidden = false;
  ui['frame-empty'].hidden = false;
}

function openBoard(retry = false) {
  clearTimeout(boardTimer);
  boardVisible = false;
  reviewLinkHandled = false;
  ui['frame-message'].textContent = '제품 화면을 불러오고 있습니다.';
  ui['frame-retry'].hidden = true;
  ui['frame-empty'].hidden = false;
  const url = new URL(projectUrl('/canvas-board'), location.origin);
  let requested = new URLSearchParams(location.search).get('screen');
  if (!requested && lastScreenKey) {
    try { requested = localStorage.getItem(lastScreenKey); } catch { /* open the first screen */ }
  }
  if (/^[a-z0-9-]{1,100}$/.test(requested ?? '')) url.searchParams.set('screen', requested);
  if (retry) url.searchParams.set('retry', Date.now());
  board.src = url.href;
  board.hidden = false;
  boardTimer = setTimeout(() => canvasLoadError('캔버스 화면이 아직 열리지 않았습니다.'), 12000);
}

async function start(retry = false) {
  if (boardReopening) return;
  boardReopening = true;
  try {
    const snapshot = await request(pmMode ? '/api/workspace?review=pm' : '/api/workspace');
    ({ state, project, requestKey, frameEditor } = snapshot);
    proposals = snapshot.proposals ?? [];
    reviewPrototypes = Array.isArray(snapshot.reviewPrototypes) ? snapshot.reviewPrototypes : [];
    frameEditors = snapshot.frameEditors ?? (frameEditor ? [frameEditor] : []);
    areaInspectionFrame = snapshot.areaInspectionFrame;
    projectDesign = snapshot.design;
    handoffFrameId = snapshot.handoffEnabled ? project?.offlineHandoff?.frameId : undefined;
    pmReview = snapshot.pmReview;
    if (pmReview) {
      ui['pm-source'].textContent = pmReview.source;
      ui['pm-policy-version'].textContent = pmReview.policyRevision.slice(0, 8);
      ui['pm-spacing-label'].textContent = pmReview.comparison ? frameEditor.spacing[frameEditor.baseline] + 'px → ' +
        frameEditor.spacing[pmReview.comparison] + 'px' : '';
      ui['pm-compare-title'].parentElement.hidden = !pmReview.comparison;
    }
    if (snapshot.projects?.length) {
      const select = ui['project-select'];
      const active = snapshot.projects.find(item => item.id === snapshot.activeProject);
      if (active) {
        lastScreenKey = 'policy-canvas.screen.' + active.id;
        select.replaceChildren(...snapshot.projects.map(item => new Option(item.name, item.id)));
        select.value = active.id;
        ui['project-repository'].hidden = !active.repository;
        if (active.repository) ui['project-repository'].href = 'https://github.com/' + active.repository;
        else ui['project-repository'].removeAttribute('href');
        ui['project-settings'].href = '/p/' + active.id + '/settings';
        ui['project-repository'].title = active.repository;
        ui['project-repository'].setAttribute('aria-label', active.name + ' 개발 요청 대상 저장소');
        ui['project-subtitle'].hidden = true;
        ui['project-switcher'].hidden = false;
      }
    }
    for (const policy of snapshot.policies ?? []) policies.set(policy.id, policy);
    ui['project-subtitle'].textContent = project?.inventory ?
      project.name + ' · 프레임 ' + project.inventory.total + '개' : project?.name || '프로젝트 연결 대기';
    if (project?.canvas) openBoard(retry);
    else canvasLoadError('프로젝트의 캔버스 화면을 불러오지 못했습니다.');
  } catch (error) {
    canvasLoadError(error.message);
  } finally {
    boardReopening = false;
  }
  if (!retry) await loadModels().catch(error => notice(error.message, true));
}
ui['frame-list'].href = projectUrl('/screens');
document.getElementById('project-tools').href = projectUrl('/tools');
document.querySelector('.identity').href = projectUrl('/');
ui['project-select'].addEventListener('change', event => {
  if (/^[a-z0-9-]{1,64}$/.test(event.target.value)) location.assign('/p/' + event.target.value + '/');
});
ui['frame-retry'].addEventListener('click', () => start(true));
void start();
