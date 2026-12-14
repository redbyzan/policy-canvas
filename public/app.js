import { conversationEntries, conversationHistoryUrl, conversationLocation as buildConversationLocation,
  conversationTitle, prototypeObservationStatus, renderConversationLibraryList, renderConversationPopover,
  workflowPrototypeStatus, workflowVerification } from './canvas-conversations.js';
import { encodeAttachment } from './attachment-encoding.js';
import { setupCanvasFiles } from './canvas-files.js';
import { isSuggestionKey, isVirtualSpace, suggestedComposerText, supportsSpaceAcceptance } from './composer-suggestion.js';
import { attachmentAccept, attachmentBytes, attachmentFormat, attachmentLimit, canvasFileAccept, canvasFileFormat } from './attachment-rules.mjs';
import { reviewPrototypeUrl } from './review-prototype.mjs';
import { designBaselineValue, designPropertyLabel, matchesDesignArea } from './composer-edit.mjs';
import { setupPolicyReader } from './policy-reader.js';
import { setupProductTests } from './product-tests.js';
import { renderPolicyDocument } from './policy-document.js';
import { parseStateEvent, verificationCases, workflowStates } from './workflow-machine.mjs';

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
const conversationLibrary = location.pathname === projectUrl('/conversations');
document.body.toggleAttribute('data-conversation-library', conversationLibrary);
const pageParams = new URLSearchParams(location.search);
const pmMode = pageParams.get('review') === 'pm';
const openDialogueOnLoad = pageParams.get('panel') === 'ai' || pageParams.get('chat') === 'center' || pageParams.has('conversation');
const reviewLinkScreen = pageParams.get('panel') === 'policy' ? pageParams.get('screen') : null;
const reviewLinkDigest = pageParams.get('draft');
let lastScreenKey;
let lastConversationKey;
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
let activeProjectId;
let proposals = [];
let reviewPrototypes = [];
let requestKey;
let frameEditor;
let frameEditors = [];
let areaInspectionFrame;
let screenAuthoring;
let projectDesign;
let projectPolicyContext;
let emptyStartToken = 0;
let screenEditing;
let selectedArea;
let areaPoint;
let areaComposerOpen = false;
let openingAreaRequest;
let dialogueArea;
let policyRequest;
let selected;
let target;
let activeConversationId;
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
let newPolicyFrame;
let screenRegistrationId;
let policyRegistrationId;
let dialoguePending;
let attachmentPreview;
let developmentRequestSession;
let handoffFrameId;
let handoffSession;
let handoffReviewSession;
let libraryLoaded = false;
let conversationResumeFrames = {};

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
  if (tab !== next && next === 'screen') productTests.refreshOverview();
  tab = next;
  if (conversationLibrary) ui['conversation-library-return-chat'].hidden = next === 'ai';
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
function currentConversation(id = dialogueTarget()) {
  const conversation = state.conversations?.[activeConversationId];
  return conversation?.frameId === id ? conversation : undefined;
}

function chatWork(id = dialogueTarget()) { return currentConversation(id) ?? work(id); }
function chatReferences(id) {
  return (referenceFrames.get(conversationKey(id, false)) ?? currentConversation(id)?.references ?? []).filter(item => frames.has(item));
}

function chatBase(id) {
  const key = conversationKey(id, false);
  if (revisionBases.has(key)) return revisionBases.get(key);
  const policyId = currentConversation(id)?.basePolicyId;
  return policyId === 'workspace:approved' ? activePolicy(id) : framePolicies(id).find(policy => policy.id === policyId);
}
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

function editPreviewState(edit) {
  return edit?.preview ? '적용 전' : edit?.applied ? '적용됨' : '시안 없음';
}
function conversationKey(id = dialogueTarget(), editing = Boolean(screenEditing)) {
  return editing ? 'screen-edit:' + (screenEditing?.editor.designRevision ?? id) : currentConversation(id)?.id ?? id;
}

function renderConversationList() {
  const active = currentConversation()?.id ?? 'screen:' + dialogueTarget();
  renderConversationPopover({
    empty: ui['conversation-list-empty'], items: ui['conversation-list-items'],
  }, conversationEntries(state, frames), {
    active, busy, dateTitle: reviewTimeFormat,
    selectConversation: id => {
      activateConversation(id, true);
      ui['conversation-list'].hidePopover();
      ui.message.focus({ preventScroll: true });
    },
  });
}

function conversationLocation(entry, path = '/conversations') {
  return buildConversationLocation(entry, { path, projectPolicyId: projectPolicyContext?.id, resumeFrames: conversationResumeFrames, projectUrl });
}

function isProjectPolicyConversation(entry) { return Boolean(entry && entry.frameId === projectPolicyContext?.id); }

function renderConversationLibrary() {
  if (!conversationLibrary || !libraryLoaded) return;
  renderConversationLibraryList({
    items: ui['conversation-library-items'], filter: ui['conversation-library-filter'], status: ui['conversation-library-status'],
    create: ui['conversation-library-new'], retry: ui['conversation-library-retry'],
    emptyTitle: ui['conversation-library-empty-title'], emptyCopy: ui['conversation-library-empty-copy'],
  }, conversationEntries(state, frames), {
    frames, busy, active: workspace.hasAttribute('data-library-detail') ? activeConversationId : undefined,
    dateTitle: reviewTimeFormat, locationFor: conversationLocation,
    selectConversation: id => {
      if (activateConversation(id, true)) ui['conversation-library-detail-title'].focus({ preventScroll: true });
    },
  });
}

function renderConversationLibraryDetail() {
  if (!conversationLibrary || !workspace.hasAttribute('data-library-detail')) return;
  const entry = conversationEntries(state, frames).find(item => item.id === activeConversationId);
  if (!entry) return;
  const frame = frames.get(entry.screenReceipt?.id) ?? frames.get(entry.frameId) ?? frames.get(conversationResumeFrames[entry.id]);
  ui['conversation-library-detail-title'].textContent = conversationTitle(entry);
  ui['conversation-library-detail-frame'].textContent = frame?.title ?? (isProjectPolicyConversation(entry) ? '화면을 연결하기 전' :
    entry.frameTitle + (state.deletedScreens?.[entry.frameId] ? ' · 삭제된 화면' : ' · 작업 화면 연결 없음'));
  ui['conversation-library-open-canvas'].href = isProjectPolicyConversation(entry) && entry.screenReceipt ?
    workflowDraftLink(entry.screenReceipt.id) : conversationLocation(entry, '/');
  ui['conversation-library-open-canvas'].hidden = !frame;
}

function activateConversation(id, remember = false) {
  const entry = conversationEntries(state, frames).find(item => item.id === id);
  if (!entry) return false;
  if (isProjectPolicyConversation(entry) && !conversationLibrary) {
    location.assign(conversationLocation(entry));
    return true;
  }
  if (conversationActive()) saveHistoryPosition();
  if (screenEditing) exitScreenEdit(true, false);
  target = entry.frameId;
  activeConversationId = entry.id;
  dialogueArea = undefined;
  selectedArea = undefined;
  areaComposerOpen = false;
  boardAction('workspace:area-clear');
  reviewFrame = undefined;
  const displayFrame = conversationResumeFrames[entry.id] ?? target;
  if (frames.has(displayFrame) && selected !== displayFrame) {
    select(displayFrame);
    boardAction('workspace:show-screen', { id: displayFrame });
  }
  if (remember) rememberConversation(entry.id, displayFrame);
  loadComposer();
  openTab('ai');
  if (conversationLibrary) {
    workspace.setAttribute('data-library-detail', '');
    ui['conversation-library-empty'].hidden = true;
    renderConversationLibraryDetail();
    renderConversationLibrary();
  }
  return true;
}

function rememberConversation(id, frameId) {
  const projectScoped = frameId === projectPolicyContext?.id;
  try { if (lastConversationKey && !projectScoped) localStorage.setItem(lastConversationKey, id); } catch { /* The current conversation remains usable. */ }
  const url = conversationHistoryUrl(location.href, id, frameId, projectPolicyContext?.id);
  if (conversationLibrary && !workspace.hasAttribute('data-library-detail')) {
    history.pushState({ fromConversationList: true }, '', url);
    return;
  }
  history.replaceState(history.state, '', url);
}

function restoreConversation() {
  const requested = new URLSearchParams(location.search);
  if (requested.has('conversation')) return activateConversation(requested.get('conversation'));
  if (requested.has('screen') || !lastConversationKey) return false;
  try { return activateConversation(localStorage.getItem(lastConversationKey)); } catch { return false; }
}

ui['conversation-list'].addEventListener('toggle', event => {
  if (event.newState === 'open') renderConversationList();
});
ui['new-conversation'].addEventListener('click', () => {
  if (!selected) return;
  void perform('', async () => {
    const result = await request('/api/conversations', { frameId: selected });
    state = result.state;
    activateConversation(result.conversationId, true);
    ui.message.focus({ preventScroll: true });
  });
});
ui['conversation-library-filter'].addEventListener('input', renderConversationLibrary);
ui['conversation-library-retry'].addEventListener('click', () => start());
function showConversationList() {
  if (conversationActive()) saveHistoryPosition();
  workspace.removeAttribute('data-library-detail');
  ui['conversation-library-empty'].hidden = false;
  renderConversationLibrary();
  ui['conversation-library-title'].focus({ preventScroll: true });
}

ui['conversation-library-back'].addEventListener('click', () => {
  if (history.state?.fromConversationList) {
    history.back();
    return;
  }
  const url = new URL(location.href);
  url.searchParams.delete('conversation');
  url.searchParams.delete('panel');
  history.replaceState(null, '', url);
  showConversationList();
});
ui['conversation-library-return-chat'].addEventListener('click', () => {
  openTab('ai');
  ui['conversation-library-detail-title'].focus({ preventScroll: true });
});
if (conversationLibrary) window.addEventListener('popstate', () => {
  const id = new URLSearchParams(location.search).get('conversation');
  if (!id || !activateConversation(id)) showConversationList();
  else ui['conversation-library-detail-title'].focus({ preventScroll: true });
});
ui['conversation-library-new'].addEventListener('click', () => {
  const select = ui['conversation-library-new-frame'];
  select.replaceChildren(...Array.from(frames.values(), frame => new Option(frame.title, frame.id)));
  if (frames.has(selected)) select.value = selected;
  ui['conversation-library-new-error'].hidden = true;
  ui['conversation-library-new-dialog'].showModal();
  select.focus();
});
ui['conversation-library-cancel'].addEventListener('click', () => ui['conversation-library-new-dialog'].close());
ui['conversation-library-new-form'].addEventListener('submit', event => {
  event.preventDefault();
  const frameId = ui['conversation-library-new-frame'].value;
  if (busy || !frames.has(frameId)) return;
  const submit = ui['conversation-library-create'];
  const error = ui['conversation-library-new-error'];
  submit.disabled = true;
  error.hidden = true;
  void perform('', async () => {
    try {
      const result = await request('/api/conversations', { frameId });
      state = result.state;
      ui['conversation-library-new-dialog'].close();
      if (activateConversation(result.conversationId, true)) ui['conversation-library-detail-title'].focus({ preventScroll: true });
    } catch (failure) {
      error.textContent = failure.message;
      error.hidden = false;
    } finally { submit.disabled = false; }
  });
});

const creationSections = ui['screen-creation-sections'];
const screenCreationDialog = ui['new-canvas-screen-dialog'];
const policyCreationDialog = ui['new-canvas-policy-dialog'];
const unlinkedPoliciesDialog = ui['unlinked-policies-dialog'];
const deletedScreensDialog = ui['deleted-screens-dialog'];
const screenChangeDialog = ui['screen-change-dialog'];
const policyFields = ui['policy-fields-template'].content;
ui['policy-editor'].querySelector('h2').after(policyFields.cloneNode(true));
ui['unlinked-policy-fields'].append(policyFields.cloneNode(true));

function unlinkedPolicyOptions() {
  return Object.values(state.unlinkedPolicyDrafts ?? {}).map(policy => new Option(policy.title, policy.id));
}

function renderCreationControls() {
  const hasCanvasContent = frames.size > 0 || Object.keys(state.canvasFiles ?? {}).length > 0;
  ui['screens-toggle'].disabled = !frames.size;
  for (const id of ['zoom-out', 'zoom-in', 'fit-menu-toggle']) ui[id].disabled = !hasCanvasContent;
  ui['fit-screen'].disabled = !frames.has(selected);
  ui['canvas-file-upload'].disabled = !requestKey || board.hidden || busy;
  ui['new-canvas-screen'].disabled = ui['frame-create-screen'].disabled = !requestKey || busy;
  ui['start-project-policy'].disabled = !requestKey || busy;
  ui['frame-start-policy'].disabled = !requestKey || busy;
  ui['new-canvas-policy'].disabled = !requestKey || busy;
  ui['screen-management'].hidden = !frames.has(selected);
  ui['delete-screen'].disabled = busy;
  ui['open-deleted-screens'].disabled = !requestKey || busy;
  const deletedCount = Object.keys(state.deletedScreens ?? {}).length;
  renderDeletedScreensOpener(deletedCount);
  const unlinkedCount = Object.keys(state.unlinkedPolicyDrafts ?? {}).length;
  ui['open-unlinked-policies'].hidden = !unlinkedCount;
  ui['open-unlinked-policies'].disabled = busy;
  ui['open-unlinked-policies'].textContent = '연결 대기 정책 ' + unlinkedCount;
  ui['create-screen-with-ai'].hidden = !screenAuthoring || !frames.has(selected);
  ui['create-screen-with-ai'].disabled = !ready || busy;
}

function updateCreationSections() {
  const sections = Array.from(creationSections.children);
  sections.forEach((section, index) => {
    section.querySelector('legend').textContent = '섹션 ' + (index + 1);
    section.querySelector('.remove-screen-creation-section').hidden = sections.length === 1;
  });
  ui['add-screen-creation-section'].disabled = sections.length >= 6;
}

function addCreationSection(focus = false) {
  if (creationSections.children.length >= 6) return;
  const section = ui['screen-creation-section-template'].content.firstElementChild.cloneNode(true);
  section.querySelector('.remove-screen-creation-section').addEventListener('click', () => {
    const next = section.nextElementSibling ?? section.previousElementSibling;
    section.remove();
    updateCreationSections();
    next?.querySelector('input').focus();
  });
  creationSections.append(section);
  updateCreationSections();
  if (focus) section.querySelector('input').focus();
}

ui['add-screen-creation-section'].addEventListener('click', () => addCreationSection(true));
function openScreenCreation(policyId = '') {
  ui['create-canvas-screen'].hidden = !screenAuthoring;
  ui['screen-creation-unavailable'].hidden = Boolean(screenAuthoring);
  ui['screen-creation-design'].textContent = projectDesign ? projectDesign.label + ' 디자인 시스템을 적용합니다.' : '';
  ui['create-canvas-screen'].reset();
  const policies = unlinkedPolicyOptions();
  ui['screen-creation-policy-label'].hidden = !policies.length;
  ui['screen-creation-policy'].replaceChildren(new Option('연결하지 않음', ''), ...policies);
  ui['screen-creation-policy'].value = policyId;
  creationSections.replaceChildren();
  addCreationSection();
  ui['screen-creation-error'].hidden = true;
  screenRegistrationId = 'manual-' + crypto.randomUUID().replaceAll('-', '');
  screenCreationDialog.showModal();
}
ui['new-canvas-screen'].addEventListener('click', () => openScreenCreation());
ui['close-new-canvas-screen'].addEventListener('click', () => { if (!busy) screenCreationDialog.close(); });
screenCreationDialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });

function withCreationFeedback(action, error, submit, close) {
  if (busy) return;
  error.hidden = true;
  submit.disabled = true;
  close.disabled = true;
  return perform('', async () => {
    try { await action(); }
    catch (failure) {
      error.textContent = failure.message;
      error.hidden = false;
    } finally {
      submit.disabled = false;
      close.disabled = false;
    }
  });
}

function withScreenCreationFeedback(action) {
  withCreationFeedback(action, ui['screen-creation-error'], ui['save-new-canvas-screen'], ui['close-new-canvas-screen']);
}

function openRegisteredScreen(id, digest) {
  const params = new URLSearchParams({ screen: id });
  if (digest) {
    params.set('panel', 'policy');
    params.set('draft', digest);
  }
  location.assign(projectUrl('/?' + params));
}

const changeActions = {
  add: '화면 등록', edit: '변경 적용', delete: '화면 삭제', restore: '화면 복구',
};
let pendingScreenChange;

function renderChangeScope(container, change) {
  const summary = document.createElement('p');
  summary.className = 'screen-change-summary';
  const conflicts = change.findings.filter(item => item.kind === 'conflict').length;
  const count = change.findings.length - conflicts;
  summary.textContent = '정책 ' + change.inspected + '개 검사' + (change.findings.length
    ? ' · 충돌 후보 ' + conflicts + '개 · 영향 확인 ' + count + '개'
    : ' · 일치하는 충돌 후보 없음');

  const heading = document.createElement('h3');
  heading.textContent = '개발 작업 범위';
  const tasks = document.createElement('ul');
  tasks.className = 'screen-change-tasks';
  for (const text of change.scope) {
    const task = document.createElement('li');
    task.textContent = text;
    tasks.append(task);
  }
  container.replaceChildren(summary, heading, tasks);
  if (change.references?.length) {
    const files = document.createElement('details');
    const label = document.createElement('summary');
    label.textContent = '화면 등록 근거 파일 ' + change.references.length + '개';
    const list = document.createElement('ul');
    list.className = 'screen-change-tasks';
    for (const { path } of change.references) {
      const file = document.createElement('li');
      file.textContent = path;
      list.append(file);
    }
    files.append(label, list);
    container.append(files);
  }
  if (!change.findings.length) return;
  const findings = document.createElement('ul');
  findings.className = 'screen-change-findings';
  findings.setAttribute('aria-label', '범위에 포함된 기존 정책');
  for (const finding of change.findings) {
    const item = document.createElement('li');
    const title = document.createElement('strong');
    title.textContent = finding.title;
    const status = document.createElement('span');
    status.className = 'screen-change-kind';
    status.dataset.kind = finding.kind;
    status.textContent = finding.kind === 'conflict' ? '충돌 후보' : '영향 확인';
    const description = document.createElement('p');
    description.className = 'screen-notes';
    description.textContent = [finding.state, finding.scenario, finding.reason].filter(Boolean).join(' · ');
    item.append(status, title, description);
    if (finding.sourcePath) {
      const source = document.createElement('p');
      source.className = 'screen-notes';
      source.textContent = '정책 원문 · ' + finding.sourcePath;
      item.append(source);
    }
    if (finding.screenId && frames.has(finding.screenId)) {
      const link = document.createElement('a');
      link.href = projectUrl('/?' + new URLSearchParams({ screen: finding.screenId, panel: 'policy' }));
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = '정책 화면 열기';
      item.append(link);
    }
    findings.append(item);
  }
  container.append(findings);
}

function reviewCanvasChange(path, payload, afterSave, sourceError) {
  return perform('정책과의 충돌을 확인하고 있습니다.', async () => {
    if (sourceError) sourceError.hidden = true;
    try {
      const preview = await request('/api/screen-change-preview', { ...payload, operation: path });
      notice('');
      const { version, title, change } = preview;
      if (!change) {
        await afterSave(preview);
        return;
      }
      pendingScreenChange = { path, payload, version, afterSave };
      ui['screen-change-title'].textContent = changeActions[change.action] + ' 전 정책 검토';
      ui['screen-change-name'].textContent = title;
      ui['screen-change-description'].textContent = change.description;
      ui['screen-change-error'].hidden = true;
      const confirm = ui['confirm-screen-change'];
      confirm.textContent = '범위 확인 후 ' + changeActions[change.action];
      confirm.classList.toggle('screen-delete-button', change.action === 'delete');
      confirm.classList.toggle('primary', change.action !== 'delete');
      confirm.classList.toggle('secondary', change.action === 'delete');
      renderChangeScope(ui['screen-change-scope'], change);
      screenChangeDialog.showModal();
    } catch (error) {
      if (!sourceError) throw error;
      notice('');
      sourceError.textContent = error.message;
      sourceError.hidden = false;
    }
  });
}

ui['cancel-screen-change'].addEventListener('click', () => { if (!busy) screenChangeDialog.close(); });
screenChangeDialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
screenChangeDialog.addEventListener('close', () => { pendingScreenChange = undefined; });
ui['screen-change-form'].addEventListener('submit', event => {
  event.preventDefault();
  if (!pendingScreenChange) return;
  const { path, payload, version, afterSave } = pendingScreenChange;
  withCreationFeedback(async () => {
    const result = await request(path, { ...payload, reviewVersion: version });
    screenChangeDialog.close();
    await afterSave(result);
  }, ui['screen-change-error'], ui['confirm-screen-change'], ui['cancel-screen-change']);
});
ui['delete-screen'].addEventListener('click', () => {
  if (!frames.has(selected)) return;
  void reviewCanvasChange('/api/delete-screen', { frameId: selected }, ({ nextScreen }) => {
    const params = nextScreen ? '?' + new URLSearchParams({ screen: nextScreen }) : '';
    location.replace(projectUrl('/' + params));
  });
});

function renderDeletedScreensOpener(count) {
  const badge = ui['deleted-screens-count'];
  badge.hidden = !count;
  badge.textContent = count > 99 ? '99+' : String(count);
  ui['open-deleted-screens'].setAttribute('aria-label', count ? '삭제한 화면 ' + count + '개' : '삭제한 화면');
}

function deletedScreenItem(frameId, entry) {
  const title = entry.title || frameId;
  const item = document.createElement('li');
  item.className = 'deleted-screen';
  item.dataset.state = entry.restorable ? 'restorable' : 'unavailable';
  const glyph = document.createElement('span');
  glyph.className = 'deleted-screen-glyph';
  glyph.setAttribute('aria-hidden', 'true');
  const details = document.createElement('div');
  details.className = 'deleted-screen-details';
  const name = document.createElement('p');
  name.className = 'deleted-screen-name';
  name.textContent = title;
  details.append(name);
  const meta = document.createElement('p');
  meta.className = 'deleted-screen-meta';
  const date = new Date(entry.deletedAt);
  if (Number.isFinite(date.getTime())) {
    const time = document.createElement('time');
    time.dateTime = date.toISOString();
    time.textContent = reviewTimeFormat.format(date);
    meta.append(time, ' 삭제');
  } else meta.textContent = '삭제 시각 기록 없음';
  details.append(meta);
  item.append(glyph, details);
  if (!entry.restorable) {
    const reason = document.createElement('p');
    reason.className = 'deleted-screen-reason';
    reason.textContent = '복구 불가 · 원본 화면 파일이 없어 기록만 남아 있습니다.';
    details.append(reason);
    return item;
  }
  const restore = document.createElement('button');
  restore.type = 'button';
  restore.className = 'secondary deleted-screen-restore';
  restore.textContent = '복구';
  restore.setAttribute('aria-label', title + ' 복구');
  restore.addEventListener('click', () => {
    if (busy) return;
    const error = ui['restore-screen-error'];
    item.append(error);
    void reviewCanvasChange('/api/restore-screen', { frameId }, restored => {
      deletedScreensDialog.close();
      openRegisteredScreen(restored.frameId);
    }, error);
  });
  item.append(restore);
  return item;
}

ui['open-deleted-screens'].addEventListener('click', () => {
  const entries = Object.entries(state.deletedScreens ?? {})
    .sort(([, left], [, right]) => (right.deletedAt ?? '').localeCompare(left.deletedAt ?? ''));
  const error = ui['restore-screen-error'];
  error.hidden = true;
  ui['deleted-screens-list'].after(error);
  const restorable = entries.filter(([, entry]) => entry.restorable).length;
  ui['deleted-screens-empty'].hidden = Boolean(entries.length);
  ui['deleted-screens-intro'].hidden = !entries.length;
  ui['deleted-screens-summary'].hidden = !entries.length;
  if (entries.length) deletedScreensDialog.setAttribute('aria-describedby', 'deleted-screens-intro');
  else deletedScreensDialog.removeAttribute('aria-describedby');
  ui['deleted-screens-summary'].textContent = restorable === entries.length
    ? entries.length + '개 · 최근 삭제 순'
    : entries.length + '개 중 ' + restorable + '개 복구 가능 · 최근 삭제 순';
  ui['deleted-screens-list'].replaceChildren(...entries.map(([frameId, entry]) => deletedScreenItem(frameId, entry)));
  deletedScreensDialog.showModal();
});
ui['close-deleted-screens'].addEventListener('click', () => { if (!busy) deletedScreensDialog.close(); });
deletedScreensDialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });

const singleLine = text => text.trim().replace(/\s*[\r\n]+\s*/g, ' ');
ui['create-canvas-screen'].addEventListener('submit', event => {
  event.preventDefault();
  const fields = event.currentTarget.elements;
  const input = { title: singleLine(fields.namedItem('title').value), summary: singleLine(fields.namedItem('summary').value),
    sections: Array.from(creationSections.children, section => ({
      title: singleLine(section.querySelector('[name="section-title"]').value),
      content: singleLine(section.querySelector('[name="section-content"]').value),
    })) };
  const policyDraftId = ui['screen-creation-policy'].value || undefined;
  void reviewCanvasChange('/api/create-screen', { screenId: screenRegistrationId, input, policyDraftId }, ({ receipt, policyDigest }) => {
    screenCreationDialog.close();
    openRegisteredScreen(receipt.id, policyDigest);
  }, ui['screen-creation-error']);
});
ui['create-screen-with-ai'].addEventListener('click', () => {
  const frameId = selected;
  if (!frameId || !ready || !screenAuthoring) return;
  withScreenCreationFeedback(async () => {
    const result = await request('/api/conversations', { frameId });
    state = result.state;
    screenCreationDialog.close();
    if (activateConversation(result.conversationId, true)) {
      ui.message.value = '프로젝트 디자인 시스템으로 새 화면을 만들어 주세요. ';
      ui.message.dispatchEvent(new Event('input', { bubbles: true }));
      ui.message.focus();
    }
  });
});

function hasPolicyDraft(id) { return Boolean(work(id).draft && !approved(id)); }

function renderPolicyCreationChoice() {
  const id = ui['new-policy-screen'].value;
  const existing = hasPolicyDraft(id);
  ui['unlinked-policy-fields'].hidden = ui['unlinked-policy-fields'].disabled = Boolean(id);
  ui['begin-new-canvas-policy'].textContent = id ? existing ? '기존 초안 열기' : '정책 초안 작성' : '정책 초안 저장';
  ui['new-policy-screen-status'].textContent = !id ? '프로젝트에 먼저 저장하고 화면이 준비되면 연결할 수 있습니다.' :
    existing ? '이 화면에는 이미 검토 중인 초안이 있습니다.' : '작성한 정책은 이 화면에 초안으로 저장됩니다.';
}

ui['start-project-policy'].addEventListener('click', startProjectPolicy);
ui['new-canvas-policy'].addEventListener('click', () => {
  const picker = ui['new-policy-screen'];
  ui['choose-new-policy-screen'].reset();
  picker.replaceChildren(new Option('화면 없이 먼저 작성', ''), ...Array.from(frames.values(), frame => new Option(frame.title, frame.id)));
  if (frames.has(selected)) picker.value = selected;
  policyRegistrationId = 'draft-' + crypto.randomUUID().replaceAll('-', '');
  ui['policy-creation-error'].hidden = true;
  renderPolicyCreationChoice();
  policyCreationDialog.showModal();
});
ui['new-policy-screen'].addEventListener('change', renderPolicyCreationChoice);
ui['close-new-canvas-policy'].addEventListener('click', () => { if (!busy) policyCreationDialog.close(); });
policyCreationDialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
ui['choose-new-policy-screen'].addEventListener('submit', event => {
  event.preventDefault();
  const id = ui['new-policy-screen'].value;
  if (busy) return;
  if (!id) {
    const input = policyInput(event.currentTarget);
    withCreationFeedback(async () => {
      const result = await request('/api/create-unlinked-policy', { policyDraftId: policyRegistrationId, input });
      state = result.state;
      policyCreationDialog.close();
      openUnlinkedPolicies(result.policyDraftId);
    }, ui['policy-creation-error'], ui['begin-new-canvas-policy'], ui['close-new-canvas-policy']);
    return;
  }
  if (!frames.has(id)) return;
  policyCreationDialog.close();
  if (hasPolicyDraft(id)) {
    if (editingFrame === id) openTab('policy');
    else location.assign(projectUrl('/?' + new URLSearchParams({ screen: id, panel: 'policy' })));
    return;
  }
  if (id !== selected) {
    select(id);
    boardAction('workspace:show-screen', { id });
  }
  if (editingFrame !== id) {
    fillPolicyEditor({});
    editingFrame = newPolicyFrame = id;
  }
  openTab('policy');
  ui['policy-editor'].elements.namedItem('title').focus();
});

function openUnlinkedPolicies(policyId) {
  const policies = ui['unlinked-policy-select'];
  policies.replaceChildren(...unlinkedPolicyOptions());
  if (policyId) policies.value = policyId;
  const eligible = Array.from(frames.values()).filter(frame => !hasPolicyDraft(frame.id));
  const picker = ui['unlinked-policy-frame'];
  picker.replaceChildren(...eligible.map(frame => new Option(frame.title, frame.id)));
  if (eligible.some(frame => frame.id === selected)) picker.value = selected;
  ui['unlinked-policy-frame-label'].hidden = picker.disabled = !eligible.length;
  ui['attach-unlinked-policy-submit'].hidden = !eligible.length;
  ui['unlinked-policy-no-frames'].hidden = Boolean(eligible.length);
  ui['unlinked-policy-error'].hidden = true;
  unlinkedPoliciesDialog.showModal();
}

ui['open-unlinked-policies'].addEventListener('click', () => openUnlinkedPolicies());
ui['close-unlinked-policies'].addEventListener('click', () => { if (!busy) unlinkedPoliciesDialog.close(); });
unlinkedPoliciesDialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
ui['screen-from-unlinked-policy'].addEventListener('click', () => {
  unlinkedPoliciesDialog.close();
  openScreenCreation(ui['unlinked-policy-select'].value);
});
ui['view-unlinked-policy'].addEventListener('click', event => {
  const policy = state.unlinkedPolicyDrafts?.[ui['unlinked-policy-select'].value];
  if (policy) openPolicyDocument(policy.title, policy.source, event.currentTarget);
});
ui['attach-unlinked-policy'].addEventListener('submit', event => {
  event.preventDefault();
  withCreationFeedback(async () => {
    const { frameId, digest } = await request('/api/attach-policy-draft', { frameId: ui['unlinked-policy-frame'].value,
      policyDraftId: ui['unlinked-policy-select'].value });
    unlinkedPoliciesDialog.close();
    openRegisteredScreen(frameId, digest);
  }, ui['unlinked-policy-error'], ui['attach-unlinked-policy-submit'], ui['close-unlinked-policies']);
});

function framePolicies(id) {
  return [...(frames.get(id)?.policies ?? []), ...(work(id).links ?? [])];
}

function currentDraft(id = policyTarget()) {
  const draft = work(id).draft;
  if (!project || !draft || state.deletedScreens?.[id] || (draft.manifest.frameId ?? 'layout') !== id) return false;
  const frame = frames.get(id);
  if (draft.manifest.interaction === 'document-review') {
    return Boolean(frame && draft.manifest.artifact === (state.workflowScreenArtifacts?.[id] || frame.artifact || project.artifact) &&
      draft.manifest.commit === (frame.commit || project.commit));
  }
  return project.artifact === draft.manifest.artifact && (!draft.manifest.commit || draft.manifest.commit === project.commit);
}

function approved(id = policyTarget()) {
  const record = work(id);
  return currentDraft(id) && record.approved?.digest === record.draft.digest;
}

function declined(id = policyTarget()) {
  const record = work(id);
  return currentDraft(id) && Boolean(record.declinedDrafts?.[record.draft.digest]);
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

function viewableDraftSource(id = policyTarget()) {
  return inspectionFor(id)?.source ?? (approved(id) || declined(id) || !currentDraft(id) ? work(id).draft?.source : undefined);
}

function syncPolicyDraft() {
  const id = policyTarget();
  const { draft } = work(id);
  const source = viewableDraftSource(id);
  const shownAsApproved = approved(id) && policyId === 'workspace:approved';
  ui['draft-content'].hidden = !draft || editingFrame === id || shownAsApproved;
  ui['open-draft-policy-document'].hidden = !source || shownAsApproved || !(approved(id) || declined(id) || !currentDraft(id));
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

async function copyText(value, trigger) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }
  const temporary = document.createElement('textarea');
  temporary.className = 'sr-only';
  temporary.tabIndex = -1;
  temporary.value = value;
  (trigger.closest('dialog[open]') ?? document.body).append(temporary);
  try {
    temporary.select();
    if (!document.execCommand('copy')) throw new Error('복사 실패');
  } finally {
    temporary.remove();
    trigger.focus({ preventScroll: true });
  }
}

const policyDocuments = setupPolicyReader({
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
  copyText, perform, isBusy: () => busy, inspectionFor,
  frameTitle: frameId => frames.get(frameId)?.title ?? '',
  canApprove: frameId => currentDraft(frameId) && !approved(frameId) && !declined(frameId) && !changedReviewLink(frameId),
  approve: async ({ frameId, digest, inspection }) => {
    state = await request('/api/approve', { digest, frameId, inspection });
    if (policyTarget() === frameId && tab === 'policy') policyId = 'workspace:approved';
    notice('이 화면에 승인한 정책을 연결했습니다.');
  },
});
const openPolicyDocument = policyDocuments.open;
const setInlinePolicy = (id, source) => policyDocuments.setInline(ui[id], source);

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
  const history = screenEditing ? screenEditWork()?.history ?? [] : chatWork(id).history;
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
    if (item.role === 'assistant' && item.policyRequest) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'secondary policy-request-link';
      button.textContent = '이 화면의 정책 열기';
      button.addEventListener('click', () => openRequestedPolicy(item.policyRequest));
      body.append(button);
    }
    message.append(body);
    const actions = messageActions(item);
    if (actions) message.append(actions);
    return message;
  }));
}

const workflowPanels = new Map();
let workflowPolicyEditor;
let prototypeDialog;

function conversationWorkflow(entry) {
  return Boolean(entry && (isProjectPolicyConversation(entry) || entry.workflowPolicy || workflowPanels.has(entry.id)));
}

function workflowConversationLink(entry) {
  return conversationLocation(entry, isProjectPolicyConversation(entry) ? '/conversations' : '/');
}

function workflowForScreen(id) {
  if (!id) return;
  return Object.values(state.conversations ?? {}).find(entry => entry.workflowPolicy && entry.screenReceipt?.id === id);
}

function workflowDraftLink(id) {
  const params = new URLSearchParams({ screen: id, panel: 'policy' });
  const draft = work(id).draft;
  if (draft?.digest) params.set('draft', draft.digest);
  return projectUrl('/?' + params);
}

function renderWorkflowReviewHistory(entry) {
  const current = workflowVerification(entry);
  const previous = [...(entry.prototypeVerifications ?? [])].reverse().filter(report => report.at !== current?.at);
  ui['workflow-review-history'].hidden = previous.length === 0;
  ui['workflow-review-history-list'].replaceChildren(...previous.map(report => {
    const row = document.createElement('li');
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    const passed = report.cases.filter(item => item.passed).length;
    summary.textContent = [prototypeObservationStatus(report), passed + '/' + report.cases.length + '개 사례',
      report.at && formatReviewTime(report.at)].filter(Boolean).join(' · ');
    const version = document.createElement('p');
    version.className = 'screen-notes';
    version.textContent = '정책 ' + report.version.draftDigest.slice(0, 8) + ' · 실행 ' + report.version.artifact.slice(0, 8);
    const list = document.createElement('ul');
    for (const item of report.cases) {
      const observation = document.createElement('li');
      observation.textContent = item.label + ' · ' + workflowCaseText(item.observed);
      list.append(observation);
    }
    details.append(summary, version, list);
    row.append(details);
    return row;
  }));
}

function renderConversationWorkflow(entry, allowed) {
  const visible = allowed && conversationWorkflow(entry);
  const editing = visible && workflowPolicyEditor === entry.id;
  const expanded = visible && (editing || (workflowPanels.get(entry.id) ??
    !(ui.message.value.trim() || entry.history.some(message => message.role === 'user'))));
  const panel = ui['conversation-workflow'];
  const details = ui['workflow-details'];
  const position = panel.hidden === visible || (visible && details.hidden === expanded) ? captureChatScroll() : undefined;
  ui['workflow-toggle'].hidden = !allowed || visible;
  ui['workflow-toggle'].setAttribute('aria-expanded', String(visible));
  panel.hidden = !visible;
  panel.toggleAttribute('data-compact', visible && !expanded);
  details.hidden = !expanded;
  const collapse = ui['workflow-collapse'];
  collapse.setAttribute('aria-expanded', String(expanded));
  collapse.textContent = expanded ? '접기' : '펼치기';
  collapse.disabled = editing;
  if (position) restoreChatScroll(position);
  if (!visible) return;
  renderWorkflowReviewHistory(entry);

  const { workflowPolicy: policy, screenReceipt, prototypeReceipt } = entry;
  const file = state.canvasFiles?.[entry.canvasFileId];
  const fileScreen = Boolean(file && entry.canvasFilePurpose === 'screen');
  const canPrepareScreen = screenAuthoring || Boolean(file);
  const screenProposal = entry.screenProposal?.policyDigest === policy?.digest ? entry.screenProposal : undefined;
  const prototypeProposal = entry.prototypeProposalCurrent !== false ? entry.prototypeProposal : undefined;
  const screenId = screenReceipt?.id;
  const policyApproved = Boolean(screenId && approved(screenId));
  const report = workflowVerification(entry);
  const prototypeReady = prototypeReceipt && entry.prototypeCurrent !== false;
  const active = (!policy && (!fileScreen || screenId)) || screenId && !policyApproved ? 'policy' : !screenId ? 'screen' : 'prototype';
  ui['workflow-title'].textContent = screenReceipt?.title ?? screenProposal?.spec.title ?? policy?.title ?? '정책·화면 제작';
  ui['workflow-context'].textContent = file ? '참고 파일 · ' + file.name :
    isProjectPolicyConversation(entry) ? (screenReceipt ? '등록한 화면 · ' + screenReceipt.title : '프로젝트 정책 · 화면 연결 전') :
    '작업 기준 화면 · ' + (frames.get(entry.frameId)?.title ?? entry.frameTitle);
  ui['workflow-policy-status'].textContent = policyApproved ? '승인됨' : screenId && policy ? (declined(screenId) ? '거절됨' : '승인 대기') :
    policy ? '초안 작성됨' : '작성 전';
  ui['workflow-screen-status'].textContent = screenId ? '등록됨' : screenProposal ? '시안 준비됨' : '제작 전';
  ui['workflow-prototype-status'].textContent = workflowPrototypeStatus(entry);
  for (const stage of ['policy', 'screen', 'prototype']) {
    if (stage === active) ui['workflow-' + stage + '-step'].setAttribute('aria-current', 'step');
    else ui['workflow-' + stage + '-step'].removeAttribute('aria-current');
  }
  ui['workflow-policy-actions'].hidden = !policy || editing;
  ui['edit-workflow-policy'].disabled = busy;
  ui['workflow-policy-editor'].hidden = !editing;
  ui['save-workflow-policy'].disabled = busy;
  ui['workflow-preview-early'].hidden = !screenId || !policy || policyApproved || Boolean(prototypeProposal);
  ui['workflow-preview-early'].disabled = busy || !ui.model.value;
  const screenLink = ui['workflow-screen-link'];
  screenLink.hidden = !screenId;
  if (screenId) screenLink.href = projectUrl('/?' + new URLSearchParams({ screen: screenId }));

  let next;
  if (!policy && (!fileScreen || screenId)) next = ['draft-policy', 'AI로 정책 초안 만들기', file ?
    '참고 파일을 바탕으로 적용 조건, 사용자 행동과 기대 결과를 정리합니다.' : '정책의 목적, 적용 조건, 사용자 행동과 기대 결과를 AI와 정리하세요.'];
  else if (!screenId && screenProposal) next = ['review-screen', '화면 시안 검토', policy ? '화면과 함께 등록할 정책을 확인하세요.' : '파일을 바탕으로 만든 화면 시안을 검토하세요.'];
  else if (!screenId) next = ['prepare-screen', 'AI로 화면 시안 만들기', canPrepareScreen ?
    (file ? '참고 파일을 바탕으로 화면 시안을 만듭니다.' : '원하는 화면을 설명하면 프로젝트 디자인 시스템으로 시안을 만듭니다.') :
    '화면을 만들려면 프로젝트 설정에서 디자인 시스템을 연결해 주세요.'];
  else if (!policyApproved) next = ['review-policy', '정책 열어 검토', prototypeProposal ?
    '합성 동작을 먼저 볼 수 있습니다. 관찰 결과를 기록하려면 이 화면의 정책을 승인하세요.' : '등록한 화면에 연결된 정책 내용을 열어 승인하세요.'];
  else if (prototypeProposal) next = ['preview-prototype', '실행 프로토타입 미리보기', '합성 동작을 확인한 뒤 프로토타입을 등록하세요.'];
  else if (prototypeReady) next = ['run-prototype', '프로토타입 실행', report?.passed ?
    '현재 실행 버전의 관찰 결과를 확인합니다.' : '동작을 확인하고 사례별 관찰 결과를 기록하세요.'];
  else next = ['prepare-prototype', 'AI로 프로토타입 만들기', '승인한 정책의 합성 동작을 확인할 수 있습니다.'];

  const [action, label, guidance] = next;
  const button = ui['workflow-next'];
  button.dataset.action = action;
  button.textContent = label;
  button.hidden = editing;
  button.disabled = busy || (['draft-policy', 'prepare-screen', 'prepare-prototype'].includes(action) && !ui.model.value) ||
    (action === 'prepare-screen' && !canPrepareScreen) ||
    (action === 'draft-policy' && !file && !ui.message.value.trim() && !entry.history.some(message => message.role === 'user'));
  ui['workflow-guidance'].textContent = guidance;
  ui['workflow-guidance'].hidden = editing;
  const extra = ui['workflow-preview-early'];
  if (prototypeProposal && !policyApproved) {
    extra.hidden = false;
    extra.textContent = '합성 동작 보기';
    extra.disabled = busy;
  } else if (policyApproved && prototypeReady && !prototypeProposal) {
    extra.hidden = false;
    extra.textContent = '프로토타입 다시 만들기';
  } else extra.textContent = 'AI로 실행 프로토타입 만들기';
}

async function changeWorkflow(entry, action, fields = {}) {
  ({ state } = await request('/api/conversation-workflow', {
    frameId: entry.frameId, conversationId: entry.id, action, ...fields,
  }));
}

function prepareWorkflow(entry, action) {
  const text = ui.message.value.trim();
  const noticeText = {
    'draft-policy': '대화에서 합의한 내용으로 정책 초안을 작성하고 있습니다.',
    'prepare-screen': '프로젝트 디자인 시스템으로 화면 시안을 만들고 있습니다.',
    'prepare-prototype': '동작을 확인할 프로토타입을 만들고 있습니다.',
  };
  void perform(noticeText[action], async () => {
    await changeWorkflow(entry, action, { model: ui.model.value, text });
    if (text && currentConversation()?.id === entry.id && ui.message.value.trim() === text) {
      ui.message.value = '';
      ui.message.dispatchEvent(new Event('input', { bubbles: true }));
    }
    notice('');
    if (currentConversation()?.id !== entry.id || !conversationActive() || screenEditing || reviewFrame) return;
    renderHistory();
    renderComposer();
    if (action === 'prepare-prototype') {
      const saved = state.conversations?.[entry.id];
      if (saved?.prototypeProposal) openWorkflowPrototype(saved, true);
    } else {
      const heading = action === 'prepare-screen' ? ui['authored-screen-title'] : ui['workflow-title'];
      heading.scrollIntoView({ block: 'nearest' });
      heading.focus({ preventScroll: true });
    }
  });
}

ui['workflow-toggle'].addEventListener('click', () => {
  const entry = currentConversation();
  if (!entry) return;
  workflowPanels.set(entry.id, true);
  renderComposer();
  ui['workflow-title'].focus({ preventScroll: true });
});
ui['workflow-collapse'].addEventListener('click', () => {
  const entry = currentConversation();
  if (!entry) return;
  workflowPanels.set(entry.id, ui['workflow-details'].hidden);
  renderComposer();
});
ui['workflow-next'].addEventListener('click', () => {
  const entry = currentConversation();
  if (!entry) return;
  const { action } = ui['workflow-next'].dataset;
  if (action === 'review-screen') {
    ui['screen-authoring-card'].scrollIntoView({ block: 'nearest' });
    ui['register-authored-screen'].focus({ preventScroll: true });
  } else if (action === 'review-policy') location.assign(workflowDraftLink(entry.screenReceipt.id));
  else if (action === 'preview-prototype' || action === 'run-prototype') openWorkflowPrototype(entry, action === 'preview-prototype');
  else prepareWorkflow(entry, action);
});
ui['workflow-preview-early'].addEventListener('click', () => {
  const entry = currentConversation();
  if (!entry) return;
  if (entry.prototypeProposal && entry.prototypeProposalCurrent !== false) openWorkflowPrototype(entry, true);
  else prepareWorkflow(entry, 'prepare-prototype');
});
ui['open-workflow-policy-document'].addEventListener('click', event => {
  const policy = currentConversation()?.workflowPolicy;
  if (policy) openPolicyDocument(policy.title, policy.source, event.currentTarget);
});
ui['edit-workflow-policy'].addEventListener('click', () => {
  const entry = currentConversation();
  if (!entry?.workflowPolicy) return;
  workflowPolicyEditor = entry.id;
  ui['workflow-policy-input'].value = entry.workflowPolicy.source;
  renderComposer();
  ui['workflow-policy-input'].focus();
});
ui['cancel-workflow-policy'].addEventListener('click', () => {
  workflowPolicyEditor = undefined;
  renderComposer();
  ui['edit-workflow-policy'].focus();
});
ui['workflow-policy-editor'].addEventListener('submit', event => {
  event.preventDefault();
  const entry = currentConversation();
  if (entry?.id !== workflowPolicyEditor) return;
  const source = ui['workflow-policy-input'].value;
  void perform('정책 원문을 저장하고 있습니다.', async () => {
    await changeWorkflow(entry, 'save-policy', { source });
    workflowPolicyEditor = undefined;
    notice('정책 원문을 저장했습니다.');
  });
});

function renderWorkflowPrototypePanel(entry) {
  const receipt = entry?.prototypeReceipt;
  ui['workflow-prototype-panel'].hidden = !receipt;
  if (!receipt) return false;
  ui['workflow-prototype-name'].textContent = receipt.title;
  const report = workflowVerification(entry);
  const stateLabel = workflowPrototypeStatus(entry);
  ui['workflow-prototype-summary'].textContent = [stateLabel,
    entry.prototypeCurrent === false ? '제작 대화에서 새 버전을 만드세요.' : '',
    report && '실행 ' + report.version.artifact.slice(0, 8) + ' · 정책 ' + report.version.draftDigest.slice(0, 8),
    report?.at && formatReviewTime(report.at)].filter(Boolean).join(' · ');
  ui['run-workflow-prototype'].disabled = busy || entry.prototypeCurrent === false;
  ui['workflow-prototype-chat'].href = workflowConversationLink(entry);
  return true;
}

const workflowCases = verificationCases;
const inputLabels = { empty: '빈 값', whitespace: '공백', valid: '유효한 이름' };
const stateLabel = id => workflowStates.find(item => item.id === id)?.label ?? id;
// Graph layout: straight success path on top, separate error and retry path below.
const nodeBox = { input: [8, 12], complete: [212, 12], error: [110, 78] };
const edgeDefs = [
  { id: 'valid', from: 'input', to: 'complete', cases: ['valid'], kind: 'ok', d: 'M80 29 H212', label: '유효한 값 제출' },
  { id: 'invalid', from: 'input', to: 'error', cases: ['empty', 'whitespace'], kind: 'error', d: 'M44 46 V95 H110', label: '빈 값·공백' },
  { id: 'retry', from: 'error', to: 'complete', cases: ['retry'], kind: 'ok', d: 'M182 95 H248 V46', label: '수정 후 제출' },
];
const svgNode = (name, attrs = {}, text) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (text) node.textContent = text;
  return node;
};
const machineParts = { edges: new Map(), nodes: new Map(), rows: new Map() };
let machineBuilt = false;

function selectWorkflowCase(id, from) {
  const session = prototypeDialog;
  if (!session) return;
  session.selected = id;
  renderWorkflowMachine();
  (from ?? machineParts.rows.get(id)?.button)?.focus?.({ preventScroll: true });
}

function workflowPrototypeDetails(session, entry = state.conversations?.[session.conversationId]) {
  const details = session.preview ? entry?.prototypeProposalDetails : entry?.prototypeDetails;
  return details?.id === session.prototypeId ? details : undefined;
}

function workflowCaseForTransition(change, previous) {
  return workflowCases.find(item => {
    const [from, to, final] = item.path;
    const [first, second] = item.inputs;
    if (!final) return change.from === from && change.to === to && change.inputClass === first;
    return previous?.from === from && previous.to === to && previous.inputClass === first &&
      change.from === to && change.to === final && change.inputClass === second;
  });
}

// Built once: later renders only update attributes and text, so focus and selection survive.
function buildWorkflowMachine() {
  if (machineBuilt) return;
  machineBuilt = true;
  const graph = ui['workflow-graph'];
  const svg = graph.querySelector('svg');
  for (const edge of edgeDefs) {
    const group = svgNode('g', { class: 'edge', 'data-kind': edge.kind });
    group.append(svgNode('path', { d: edge.d, class: 'hit' }), svgNode('path', { d: edge.d, class: 'route', 'marker-end': 'url(#wf-arrow)' }));
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.edge = edge.id;
    button.textContent = edge.label;
    button.setAttribute('aria-label', edge.label + ' · ' + stateLabel(edge.from) + '에서 ' + stateLabel(edge.to));
    const choose = () => {
      const index = edge.cases.indexOf(prototypeDialog?.selected);
      selectWorkflowCase(edge.cases[index < 0 ? 0 : index], button);
    };
    group.addEventListener('click', choose);
    button.addEventListener('click', choose);
    svg.append(group);
    graph.append(button);
    machineParts.edges.set(edge.id, { group, button });
  }
  const defs = svgNode('defs');
  const marker = svgNode('marker', { id: 'wf-arrow', viewBox: '0 0 8 8', refX: '7', refY: '4', markerWidth: '7', markerHeight: '7', markerUnits: 'userSpaceOnUse', orient: 'auto' });
  marker.append(svgNode('path', { d: 'M0 0 L8 4 L0 8 z', fill: 'context-stroke' }));
  defs.append(marker);
  svg.prepend(defs);
  for (const { id, label } of workflowStates) {
    const [x, y] = nodeBox[id];
    const group = svgNode('g', { class: 'node' });
    group.append(svgNode('rect', { x, y, width: 72, height: 34, rx: 8 }), svgNode('text', { x: x + 36, y: y + 21, 'text-anchor': 'middle' }, label));
    svg.append(group);
    machineParts.nodes.set(id, group);
  }
  const body = ui['workflow-case-results'].tBodies[0];
  for (const item of workflowCases) {
    const row = document.createElement('tr');
    row.dataset.case = item.id;
    const name = document.createElement('th');
    name.scope = 'row';
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = item.label;
    button.addEventListener('click', () => selectWorkflowCase(item.id, button));
    const binding = document.createElement('small');
    name.append(button, binding);
    const cells = [document.createElement('td'), document.createElement('td'), document.createElement('td')];
    cells[0].textContent = item.inputs.map(value => inputLabels[value]).join(' → ');
    const path = document.createElement('small');
    path.textContent = item.path.map(stateLabel).join(' → ');
    cells[0].append(path);
    cells[1].textContent = workflowCaseText({ error: item.expected.error, complete: item.expected.complete });
    row.append(name, ...cells);
    body.append(row);
    machineParts.rows.set(item.id, { row, button, binding, observed: cells[2] });
  }
}

function renderWorkflowMachine() {
  const session = prototypeDialog;
  if (!session) return;
  buildWorkflowMachine();
  const entry = state.conversations?.[session.conversationId];
  const preview = session.preview;
  const details = workflowPrototypeDetails(session, entry);
  const official = preview ? undefined : workflowVerification(entry);
  const live = details?.live === true;
  const selected = workflowCases.find(item => item.id === session.selected) ?? workflowCases[0];
  const actual = session.actual ?? 'input';
  const last = session.last;
  const lastEdge = last && edgeDefs.find(edge => edge.from === last.from && edge.to === last.to && (edge.kind === 'ok') === (last.inputClass === 'valid'));
  for (const [id, group] of machineParts.nodes) group.toggleAttribute('data-actual', live && id === actual);
  for (const edge of edgeDefs) {
    const { group, button } = machineParts.edges.get(edge.id);
    const onPath = edge.cases.includes(selected.id) && selected.path.some((id, index) => id === edge.to && selected.path[index - 1] === edge.from);
    group.dataset.selected = String(onPath);
    group.toggleAttribute('data-actual', Boolean(live && lastEdge === edge));
    button.setAttribute('aria-pressed', String(onPath));
  }
  for (const item of workflowCases) {
    const parts = machineParts.rows.get(item.id);
    const result = official?.cases.find(entryCase => entryCase.id === item.id);
    parts.row.dataset.selected = String(item.id === selected.id);
    parts.button.setAttribute('aria-pressed', String(item.id === selected.id));
    const text = result ? (result.passed ? '통과 · ' : '미통과 · ') + workflowCaseText(result.observed) : preview ? '등록 후 검수' : '저장된 검수 없음';
    if (parts.observed.textContent !== text) parts.observed.textContent = text;
    if (result) parts.observed.dataset.passed = String(result.passed); else delete parts.observed.dataset.passed;
    const bound = details?.policy.bindings[item.id] ?? [];
    const note = bound.length ? '정책 시나리오 · ' + bound.join(', ') : '연결된 정책 시나리오 없음';
    if (parts.binding.textContent !== note) parts.binding.textContent = note;
  }
  const status = !details ? '' : !live ? '이 실행 버전에서 실시간 전이를 보려면 프로토타입을 다시 만드세요.' :
    !last ? '현재 상태 · ' + stateLabel(actual) + ' (제출하면 갱신됩니다)' :
    '현재 상태 · ' + stateLabel(actual) + ' · 방금 ' + inputLabels[last.inputClass] + ' 제출 (' + stateLabel(last.from) + ' → ' + stateLabel(last.to) + ')' +
    (session.actualCase ? '' : ' · 연결된 검수 사례 없음');
  if (ui['workflow-actual'].textContent !== status) ui['workflow-actual'].textContent = status;
  const policy = details?.policy;
  const bindings = policy ? Object.values(policy.bindings).some(list => list.length) : false;
  ui['workflow-binding-note'].textContent = !policy ? '현재 정책 버전과 연결된 Gherkin을 확인할 수 없습니다.' : bindings ? '' :
    '이 정책에는 사례 연결 태그(@workflow-empty 등)가 없습니다. 시나리오와 사례는 자동으로 연결하지 않습니다.';
  ui['workflow-gherkin'].hidden = !policy;
  if (policy && ui['workflow-gherkin-source'].dataset.digest !== details.draftDigest) {
    ui['workflow-gherkin-source'].textContent = policy.source;
    ui['workflow-gherkin-source'].dataset.digest = details.draftDigest;
  }
}

function workflowCaseText(flags) {
  if (typeof flags === 'string') return flags;
  return (flags?.error ? '이름 오류 표시' : '이름 오류 미표시') + ' · ' +
    (flags?.complete ? '신청 완료 표시' : '신청 완료 미표시');
}

function renderWorkflowDialog() {
  if (!prototypeDialog) return;
  const { conversationId, prototypeId, preview, loaded, error } = prototypeDialog;
  ui['workflow-prototype-frame'].setAttribute('aria-busy', String(!loaded));
  const entry = state.conversations?.[conversationId];
  if (!entry) return;
  const prototype = preview ? entry.prototypeProposal : entry.prototypeReceipt;
  const report = preview ? undefined : workflowVerification(entry);
  const isApproved = Boolean(entry.screenReceipt && approved(entry.screenReceipt.id));
  const current = prototype?.id === prototypeId && (preview ? entry.prototypeProposalCurrent !== false : entry.prototypeCurrent !== false);
  ui['workflow-dialog-title'].textContent = prototype?.title ?? entry.screenReceipt?.title ?? '프로토타입';
  const policyDigest = preview ? prototype?.draftDigest : (report?.version.draftDigest ?? work(entry.screenReceipt?.id).draft?.digest);
  const version = (preview ? prototype?.artifact : report?.version.artifact) ?? prototypeId.replace(/^proto-/, '');
  ui['workflow-dialog-meta'].textContent = '합성 동작 · ' + (preview ? '등록 전' : '실행 버전 ' + version.slice(0, 8)) +
    (policyDigest ? ' · 정책 ' + policyDigest.slice(0, 8) : '');
  ui['workflow-run-status'].textContent = error || (!current ? '이 실행 버전이 변경됐습니다.' :
    !loaded ? '프로토타입을 불러오는 중입니다.' : preview ? (isApproved ? '등록 후 사례별 검수를 실행합니다.' : '등록과 공식 검수는 정책 승인 후 가능합니다.') :
    busy ? '프로토타입에서 사례를 실행하거나 저장 중입니다.' :
    report ? [prototypeObservationStatus(report), '사례 ' + report.cases.length + '/' + workflowCases.length,
      report.at && formatReviewTime(report.at)].filter(Boolean).join(' · ') : workflowPrototypeStatus(entry));
  ui['register-workflow-prototype'].hidden = !preview;
  ui['register-workflow-prototype'].disabled = !current || !isApproved || !loaded || busy;
  ui['verify-workflow-prototype'].hidden = preview;
  ui['verify-workflow-prototype'].disabled = !current || !loaded || busy || !isApproved;
  ui['reset-workflow-prototype'].disabled = !current || !loaded || busy;
  renderWorkflowMachine();
}

function workflowPrototypeUrl(session) {
  // Each navigation gets its own channel; events from an earlier page can never match it.
  session.channel = [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('');
  session.actual = 'input';
  session.actualCase = undefined;
  session.last = undefined;
  session.lastSeq = 0;
  return projectUrl('/frame?' + new URLSearchParams({ workflow: session.conversationId, prototype: session.prototypeId, channel: session.channel }));
}

function openWorkflowPrototype(entry, preview = false) {
  const candidate = preview ? entry.prototypeProposal : entry.prototypeReceipt;
  if (!candidate) return;
  prototypeDialog = { conversationId: entry.id, prototypeId: candidate.id, preview, loaded: false, trigger: document.activeElement, selected: 'empty' };
  ui['workflow-prototype-frame'].src = workflowPrototypeUrl(prototypeDialog);
  const dialog = ui['workflow-prototype-dialog'];
  if (!dialog.open) dialog.showModal();
  renderWorkflowDialog();
  ui['close-workflow-dialog'].focus();
}

function observeWorkflowCases(session) {
  const source = ui['workflow-prototype-frame'].contentWindow;
  const runId = crypto.randomUUID();
  const channel = session.channel;
  const live = workflowPrototypeDetails(session)?.live;
  return new Promise((resolve, reject) => {
    const controller = new AbortController();
    const cleanup = () => {
      clearTimeout(timer);
      controller.abort();
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('프로토타입이 응답하지 않았습니다. 처음부터 실행해 다시 검수하세요.'));
    }, 7000);
    window.addEventListener('message', event => {
      if (event.source !== source || event.origin !== 'null' || event.data?.type !== 'policy-canvas:prototype-verification' ||
          event.data.runId !== runId || !Array.isArray(event.data.observations) ||
          (live && event.data.channel !== channel)) return;
      cleanup();
      if (prototypeDialog !== session || session.channel !== channel) reject(new Error('실행이 바뀌었습니다.'));
      else resolve(event.data.observations);
    }, { signal: controller.signal });
    source.postMessage({ type: 'policy-canvas:verify-prototype', runId, channel }, '*');
  });
}

window.addEventListener('message', event => {
  const session = prototypeDialog;
  if (!session?.loaded || event.source !== ui['workflow-prototype-frame'].contentWindow || event.origin !== 'null' ||
      workflowPrototypeDetails(session)?.live !== true) return;
  const change = parseStateEvent(event.data, session.channel);
  // Only the next event of the current page, starting from the state we already show.
  if (!change || change.seq !== session.lastSeq + 1 || change.from !== session.actual) return;
  session.actualCase = workflowCaseForTransition(change, session.last)?.id;
  if (session.actualCase) session.selected = session.actualCase;
  session.lastSeq = change.seq;
  session.actual = change.to;
  session.last = change;
  renderWorkflowMachine();
});
ui['run-workflow-prototype'].addEventListener('click', () => {
  const entry = workflowForScreen(selected);
  if (entry) openWorkflowPrototype(entry);
});
ui['close-workflow-dialog'].addEventListener('click', () => ui['workflow-prototype-dialog'].close());
ui['workflow-prototype-dialog'].addEventListener('close', () => {
  const trigger = prototypeDialog?.trigger;
  prototypeDialog = undefined;
  ui['workflow-prototype-frame'].removeAttribute('src');
  if (trigger?.isConnected) trigger.focus({ preventScroll: true });
});
ui['workflow-prototype-frame'].addEventListener('load', () => {
  if (!prototypeDialog) return;
  prototypeDialog.loaded = true;
  renderWorkflowDialog();
});
ui['reset-workflow-prototype'].addEventListener('click', () => {
  if (!prototypeDialog) return;
  const frame = ui['workflow-prototype-frame'];
  prototypeDialog.loaded = false;
  prototypeDialog.error = '';
  frame.src = workflowPrototypeUrl(prototypeDialog);
  renderWorkflowDialog();
});
ui['register-workflow-prototype'].addEventListener('click', () => {
  const session = prototypeDialog;
  const entry = state.conversations?.[session?.conversationId];
  if (!entry) return;
  session.error = '';
  void perform('', async () => {
    try {
      await changeWorkflow(entry, 'register-prototype', { prototypeId: session.prototypeId });
      if (prototypeDialog === session) {
        session.preview = false;
        const receipt = state.conversations[entry.id].prototypeReceipt;
        if (session.prototypeId !== receipt.id) {
          session.prototypeId = receipt.id;
          session.loaded = false;
          ui['workflow-prototype-frame'].src = workflowPrototypeUrl(session);
        }
      }
    } catch (error) { if (prototypeDialog === session) session.error = error.message; }
  }).then(() => {
    if (prototypeDialog !== session || session.preview) return;
    const verify = ui['verify-workflow-prototype'];
    (verify.disabled ? ui['close-workflow-dialog'] : verify).focus();
  });
});
ui['verify-workflow-prototype'].addEventListener('click', () => {
  const session = prototypeDialog;
  const entry = state.conversations?.[session?.conversationId];
  if (!entry) return;
  session.error = '';
  void perform('', async () => {
    try {
      const observations = await observeWorkflowCases(session);
      await changeWorkflow(entry, 'run-verification', { prototypeId: session.prototypeId, observations });
    } catch (error) { if (prototypeDialog === session) session.error = error.message; }
  });
});

function renderScreenAuthoring(frameId) {
  const entry = currentConversation(frameId);
  const { screenProposal, screenReceipt } = chatWork(frameId);
  const canAuthor = Boolean((screenAuthoring || entry?.canvasFileId) && !screenEditing && !reviewFrame &&
    (frames.has(frameId) || isProjectPolicyConversation(entry)));
  ui['author-screen'].hidden = !canAuthor || conversationWorkflow(entry);
  ui['author-screen'].disabled = busy;
  const staleProposal = screenProposal?.policyDigest && screenProposal.policyDigest !== entry?.workflowPolicy?.digest;
  const showProposal = canAuthor && screenProposal && !staleProposal;
  ui['screen-authoring-card'].hidden = !showProposal;
  ui['register-authored-screen'].disabled = busy;
  const preview = ui['authored-screen-preview'];
  if (showProposal) {
    ui['authored-screen-title'].textContent = screenProposal.spec.title;
    const params = new URLSearchParams({ screen: frameId, proposal: screenProposal.id });
    if (currentConversation(frameId)) params.set('conversation', activeConversationId);
    const url = projectUrl('/frame?' + params);
    if (preview.getAttribute('src') !== url) preview.src = url;
    ui['authored-screen-policy'].hidden = !screenProposal.policySource;
    setInlinePolicy('authored-screen-source', screenProposal.policySource);
  } else if (preview.hasAttribute('src')) preview.removeAttribute('src');
  ui['authored-screen-receipt'].hidden = Boolean(screenEditing || !screenReceipt);
  if (screenReceipt) {
    const link = ui['open-authored-screen'];
    link.href = projectUrl('/?' + new URLSearchParams({ screen: screenReceipt.id }));
    link.textContent = screenReceipt.title + ' 화면 열기';
  }
}

ui['author-screen'].addEventListener('click', () => {
  if (!ui.message.value.trim()) {
    ui.message.value = '새 화면을 만들어 주세요. ';
    ui.message.dispatchEvent(new Event('input', { bubbles: true }));
  }
  ui.message.focus();
});
ui['register-authored-screen'].addEventListener('click', () => {
  const frameId = dialogueTarget();
  const proposalId = chatWork(frameId).screenProposal?.id;
  if (!frameId || !proposalId) return;
  const payload = { frameId, proposalId, conversationId: currentConversation(frameId)?.id,
    policyDigest: chatWork(frameId).screenProposal?.policyDigest };
  void reviewCanvasChange('/api/register-screen', payload, async result => {
    state = result.state;
    await start(true, selected);
    notice('화면을 등록하고 전송함에 개발 요청 초안을 저장했습니다.');
    renderScreenAuthoring(frameId);
    ui['open-authored-screen'].focus({ preventScroll: true });
  });
});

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
  if (!conversationActive() || busy || reviewFrame || screenEditing || ui.message.value || attachmentDrafts.get(conversationKey())?.length) return;
  const id = dialogueTarget();
  const history = chatWork(id).history;
  if (acceptedSuggestions.get(conversationKey()) !== history.length) {
    return suggestedComposerText(frames.get(id), history);
  }
}

function acceptComposerSuggestion(event) {
  if (composing) return false;
  const text = composerSuggestion();
  if (!text) return false;
  event.preventDefault();
  acceptedSuggestions.set(conversationKey(), chatWork().history.length);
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
    ? [screenEditing.original ? '기준 화면' : current ? '편집 시안' : '기준 화면', editor.label,
      designPropertyLabel(editor.property) + ' ' + spacing + 'px', editPreviewState(edit)].join(' · ')
    : '캔버스에서 ' + editor.label + ' 영역을 선택하세요.';
  ui['screen-edit-compare'].hidden = !current || !screenEditing.selected;
  ui['screen-edit-compare'].textContent = screenEditing.original ? '편집 시안 보기' : '기준 화면 보기';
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

function startScreenEdit(area, editor = frameEditor, { preselect = Boolean(area) } = {}) {
  if (busy) return;
  if (screenEditing && !area) return exitScreenEdit(true);
  if (!editor || selected !== editor.frameId) return;
  if (area && screenEditing?.selected && screenEditing.editor.designRevision === editor.designRevision) {
    screenEditing.selection = area;
    renderAreaContext();
    return;
  }
  if (conversationActive()) saveHistoryPosition();
  target = selected;
  reviewFrame = undefined;
  screenEditing = { editor, selected: false, original: false, selection: area };
  designPreviewRevision = editor.designRevision;
  workspace.setAttribute('data-screen-edit', '');
  loadComposer();
  openTab('ai');
  boardAction('workspace:edit-open', { frameId: editor.frameId,
    designRevision: editor.designRevision, preselected: preselect ? editor.domId ?? editor.component : undefined });
}
ui['edit-screen'].addEventListener('click', () => {
  if (!frames.get(selected)?.html) return startScreenEdit();
  if (screenEditing?.editor.frameId === selected) return exitScreenEdit(true);
  if (screenEditing) exitScreenEdit(false);
  boardAction('workspace:html-open', { id: selected, inspect: true });
});

function areaForDialogue(frameId) {
  if (screenEditing) return screenEditing.selection;
  return dialogueArea?.frameId === frameId ? dialogueArea : undefined;
}

function areaDraftKey(area) {
  return JSON.stringify([conversationKey(area.frameId, false), area.anchor.cssPath]);
}

function areaEditor(area) {
  return area && frameEditors.find(editor => editor.frameId === area.frameId && matchesDesignArea(editor, area.anchor));
}

function positionAreaComposer() {
  const { clientWidth: width, clientHeight: height } = board;
  const { x, y } = areaPoint ?? {};
  const anchorVisible = x >= 0 && x <= width && y >= 0 && y <= height;
  // The on-screen keyboard can shrink the board past the selected area.
  areaComposer.hidden = !areaComposerOpen || (!anchorVisible && !areaComposer.matches(':focus-within'));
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
  const property = editor?.property ?? visible?.automaticEdit?.property;
  ui['canvas-selection-name'].textContent = visible?.label ?? '';
  ui['canvas-selection-property'].hidden = !property;
  ui['canvas-selection-property'].textContent = property ? designPropertyLabel(property) : '';
  ui['canvas-selection-send'].textContent = property ? '시안 만들기' : '보내기';
  ui['canvas-selection-send'].disabled = ui['canvas-selection-question'].disabled =
    !visible || !ready || busy || Boolean(openingAreaRequest) || !areaMessage.value.trim();
  ui['canvas-selection-question'].hidden = !property;
  positionAreaComposer();
  ui['ai-area-context'].hidden = !attached;
  ui['ai-area-name'].textContent = attached?.label ?? '';
  ui['ai-area-clear'].hidden = Boolean(screenEditing);
}

areaComposer.addEventListener('submit', async event => {
  event.preventDefault();
  const area = selectedArea;
  if (!area || area.frameId !== selected || ui['canvas-selection-send'].disabled) return;
  const areaRequest = { area, text: areaMessage.value };
  let editor = areaEditor(area);
  if (event.submitter !== ui['canvas-selection-question'] && (editor || area.automaticEdit)) {
    if (!editor) {
      await perform('', async () => {
        const result = await request('/api/screen-edit/area', {
          frameId: area.frameId, screenSelection: area, automaticEdit: area.automaticEdit,
        });
        state = result.state;
        editor = result.editor;
        if (!frameEditors.some(item => item.designRevision === editor.designRevision)) frameEditors.push(editor);
      });
    }
    if (!editor || area !== selectedArea || area.frameId !== selected) return;
    areaComposerOpen = false;
    startScreenEdit(area, editor);
    if (screenEditing.selected) sendDialogue('design', areaRequest);
    else openingAreaRequest = areaRequest;
    renderComposer();
    return;
  }
  areaComposerOpen = false;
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
    const { editor } = screenEditing;
    const payload = { frameId: editor.frameId, artifact: editor.artifact, designRevision: editor.designRevision, action };
    const refresh = result => {
      state = result;
      if (screenEditing) screenEditing.original = false;
    };
    if (action === 'discard') void perform('', async () => refresh(await request('/api/screen-edit', payload)));
    else void reviewCanvasChange('/api/screen-edit', payload, refresh);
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
    const conversationId = currentConversation(frameId)?.id;
    control.addEventListener('click', () => void openAttachmentPreview(entry, frameId, control, conversationId));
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
  const key = conversationKey(frameId, false);
  const files = pending ? [] : attachmentDrafts.get(key) ?? [];
  const list = ui['attachment-list'];
  if (list.conversationKey !== key || list.files !== files || list.busy !== busy) {
    list.conversationKey = key;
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
        attachmentDrafts.set(key, files.filter(file => file !== entry));
        attachmentNotices.delete(key);
        renderComposer();
        ui.attach.focus({ preventScroll: true });
      });
      item.append(remove);
      return item;
    }));
  }
  list.hidden = !files.length;
  const notice = attachmentNotices.get(key);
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
  const key = conversationKey(frameId, false);
  const previous = attachmentDrafts.get(key) ?? [];
  const files = picked.filter(file => !previous.some(({ file: entry }) =>
    entry.name === file.name && entry.size === file.size && entry.lastModified === file.lastModified));
  let notice = '';
  if (previous.length + files.length > attachmentLimit) notice = '파일은 최대 4개까지 첨부해 주세요.';
  else if (previous.reduce((bytes, { file }) => bytes + file.size, 0) + files.reduce((bytes, file) => bytes + file.size, 0) > attachmentBytes) {
    notice = '첨부 파일의 합계는 8MB까지입니다.';
  } else if (files.some(file => !file.size || !attachmentFormat(file.name))) {
    notice = 'PNG, JPG, WebP, PDF, Word, Excel 또는 텍스트 파일을 선택해 주세요.';
  } else {
    attachmentDrafts.set(key, [...previous, ...files.map(file => {
      const { kind } = attachmentFormat(file.name);
      return { file, kind, name: file.name, preview: kind === 'image' ? URL.createObjectURL(file) : '' };
    })]);
  }
  attachmentNotices.set(key, notice);
  renderComposer();
});

async function openAttachmentPreview(entry, frameId, trigger, conversationId) {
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
      const body = entry.file ? { attachment: await encodeAttachment(entry) } : { frameId, conversationId, previewId: entry.previewId };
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
  const frame = frames.get(frameId) ?? (isProjectPolicyConversation(currentConversation(frameId)) ? projectPolicyContext : undefined);
  renderAreaContext();
  const record = work(frameId);
  const chat = chatWork(frameId);
  const { draft } = record;
  const confirmed = approved(frameId);
  const valid = currentDraft(frameId);
  const reviewing = Boolean(draft && reviewFrame === frameId);
  const pending = dialoguePending?.key === conversationKey(frameId) && dialoguePending;
  const feedback = dialogueFeedback.get(conversationKey(frameId));
  ui['ai-toggle'].textContent = reviewing ? '정책 검토' : 'AI 대화';
  ui['tab-ai'].textContent = screenEditing ? '화면 수정' : ui['ai-toggle'].textContent;
  ui['ai-toggle'].disabled = !frame && !selected;
  ui['conversation-tools'].hidden = Boolean(!conversationActive() || screenEditing || reviewing);
  ui['new-conversation'].disabled = busy || !selected;
  if (ui['conversation-tools'].hidden && ui['conversation-list'].matches(':popover-open')) ui['conversation-list'].hidePopover();
  const send = ui['talk-send'];
  const action = pending ? '중지' : '보내기';
  send.toggleAttribute('data-stop', Boolean(pending));
  send.type = pending ? 'button' : 'submit';
  send.setAttribute('aria-label', action);
  send.title = action;
  send.disabled = pending ? pending.cancelling : busy || !ready || !frame || Boolean(openingAreaRequest) || (screenEditing
    ? !screenEditing.selected || !ui.message.value.trim()
    : !ui.message.value.trim() && !attachmentDrafts.get(conversationKey(frameId, false))?.length);
  renderAttachments(frameId, pending);
  ui.attach.hidden = Boolean(screenEditing);
  if (screenEditing) {
    ui['attachment-list'].hidden = true;
    ui['attachment-notice'].hidden = true;
  }
  ui.history.toggleAttribute('data-has-draft', Boolean(ui.message.value) || (!screenEditing && Boolean(attachmentDrafts.get(conversationKey(frameId, false))?.length)));
  renderComposerSuggestion(composerSuggestion());
  renderScreenEdit();
  renderScreenAuthoring(frameId);
  ui['ai-progress'].hidden = !pending && !feedback;
  ui['ai-progress'].toggleAttribute('data-working', Boolean(pending && !pending.cancelError));
  ui['ai-progress'].classList.toggle('error', Boolean(pending?.cancelError || (feedback && !feedback.stopped)));
  ui['ai-progress'].textContent = feedback?.message || pending?.cancelError ||
    (pending?.cancelling ? '응답을 중지하고 있습니다.' :
      pending?.intent === 'propose' ? '정책 초안을 작성하고 있습니다.' :
        pending?.intent === 'design' ? 'AI가 화면 시안을 만들고 있습니다.' : 'AI가 답변하고 있습니다.');
  renderLatestResponse();
  const workflowEntry = currentConversation(frameId);
  const workflowAllowed = Boolean(workflowEntry && frame && (screenAuthoring || isProjectPolicyConversation(workflowEntry)) && !screenEditing && !reviewing &&
    (!workflowEntry.screenReceipt || workflowEntry.workflowPolicy));
  renderConversationWorkflow(workflowEntry, workflowAllowed);
  ui['talk-propose'].hidden = Boolean(screenEditing || pending || conversationWorkflow(workflowEntry)) || chat.history.at(-1)?.draftReady !== true;
  ui['talk-propose'].disabled = busy || !ready || !frame;
  ui['talk-propose'].textContent = draft ? '수정 초안 작성' : '정책 초안 작성';
  const recommendation = policies.get(chat.history.at(-1)?.recommendedPolicyId);
  ui['ai-recommendation'].hidden = Boolean(screenEditing || pending) || !recommendation;
  ui['ai-recommendation-title'].textContent = recommendation?.title ?? '';
  ui['panel-ai'].toggleAttribute('data-reviewing', reviewing);
  if ((!conversationActive() || reviewing) && ui['model-picker'].matches(':popover-open')) ui['model-picker'].hidePopover();
  ui['conversation-history'].hidden = ui.talk.hidden = reviewing;
  ui['ai-draft'].hidden = !reviewing;
  ui['open-ai-draft'].hidden = Boolean(screenEditing || conversationWorkflow(workflowEntry)) || !draft;
  ui['open-ai-draft'].disabled = busy;
  ui['open-ai-draft'].textContent = confirmed ? '승인된 정책 보기' : '초안 검토';
  const inspected = inspectionFor(frameId);
  const base = draft?.base ?? (record.previous ? { markdown: record.previous } : null);
  ui['ai-draft-title'].textContent = draft?.title ?? '';
  ui['ai-draft-version'].textContent = draft?.digest ? '정책 버전 ' + draft.digest.slice(0, 8) : '';
  const rejected = declined(frameId);
  const draftSource = inspected?.source ?? (confirmed || rejected || !valid ? draft?.source : undefined);
  ui['ai-draft-status'].textContent = confirmed ? '정책 승인됨' : rejected ? '정책 거절됨' : valid ? '정책 초안' : '화면 버전 변경';
  ui['ai-draft-base'].hidden = !base;
  ui['ai-draft-base-title'].textContent = base?.title ? '수정 기준 · ' + base.title : '이전 정책';
  setInlinePolicy('ai-draft-base-source', base?.markdown);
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
    ui['ai-show-' + mode].setAttribute('aria-pressed', String(mode === reviewMode));
  }
  ui['ai-draft-changes'].hidden = reviewMode !== 'changes';
  const sourceSelected = reviewMode === 'source';
  const sourceUnavailable = valid && !confirmed && !rejected && !inspected;
  const failure = inspectionFailure?.frameId === frameId && inspectionFailure;
  const sourceFailed = failure?.digest === draft?.digest && failure?.revision === state.revision;
  ui['ai-draft-source'].hidden = !sourceSelected || sourceUnavailable;
  if (reviewing && !ui['ai-draft-source'].hidden) setInlinePolicy('ai-draft-source', draftSource);
  ui['ai-source-feedback'].hidden = !reviewing || !sourceSelected || !sourceUnavailable;
  ui['ai-source-message'].textContent = sourceFailed ? failure.message
    : busy ? '정책 내용을 불러오는 중입니다.' : '승인할 정책 내용을 불러오세요.';
  ui['retry-ai-source'].hidden = busy;
  const canExpandSource = conversationActive() && reviewing && sourceSelected && !sourceUnavailable && draftSource;
  ui['ai-source-expand'].hidden = !canExpandSource;
  ui['ai-preview-actions'].hidden = reviewMode !== 'preview';
  const baseRule = policies.get(draft?.base?.id);
  const nearby = [frameId, ...chatReferences(frameId)];
  const baseScenario = baseRule?.scenarios.find(candidate => nearby.includes(candidate.frameId)) ?? baseRule?.scenarios[0];
  ui['ai-run-base'].hidden = !baseScenario || conversationLibrary;
  ui['ai-run-base'].dataset.scenario = baseScenario?.id ?? '';
  ui['ai-run-base'].dataset.frameId = baseScenario?.frameId ?? '';
  ui['ai-revise'].disabled = busy || !frame;
  ui['ai-approve'].hidden = !valid || confirmed || rejected;
  ui['ai-approve'].disabled = busy || !inspected;
  ui['ai-send-development-request'].hidden = !confirmed;
  ui['ai-send-development-request'].disabled = busy;
  ui['ai-approval-hint'].hidden = !valid || confirmed || rejected || Boolean(inspected);
  ui['ai-approval-hint'].textContent = sourceFailed
    ? '정책을 다시 연 뒤 승인하세요.' : '승인하려면 정책 내용을 먼저 여세요.';
  const revisionBase = chatBase(frameId);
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
  const refs = chatReferences(id);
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
      referenceFrames.set(conversationKey(id, false), refs.filter(item => item !== ref));
      renderWork();
    });
    return button;
  }));
  boardAction('workspace:context', { target: conversationActive() ? id : null, references: conversationActive() ? refs : [] });
}

function policySummary(policy) {
  return policy?.markdown.split(/\r?\n/).find(line => line.trim() && !/^[#`@-]/.test(line)) || '';
}

function readingPolicy() {
  const id = policyTarget();
  return policyId === 'workspace:approved' ? activePolicy(id) : framePolicies(id).find(policy => policy.id === policyId);
}

function setPolicy(id) {
  policyId = id;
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
  ui['revise-policy'].disabled = !policy || busy;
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
  syncPolicyDraft();
}

function renderCandidates() {
  const targetId = policyTarget();
  const attached = new Set(framePolicies(targetId).map(policy => policy.id));
  const related = new Set([targetId, ...chatReferences(targetId)].flatMap(id => frames.get(id)?.policyIds ?? []));
  const surface = frames.get(targetId)?.surface;
  const matchingSurface = new Set([...frames.values()].filter(frame => frame.surface === surface).flatMap(frame => frame.policyIds));
  const recommended = chatWork(policyTarget()).history.at(-1)?.recommendedPolicyId;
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
  setInlinePolicy('candidate-source', policy?.markdown);
  ui['link-existing'].disabled = busy || !policy || !targetId;
}

function fillPolicyEditor(input) {
  for (const field of ui['policy-editor'].querySelectorAll('textarea')) field.value = input[field.name] ?? '';
}

function renderProposals(id) {
  const items = proposals.filter(item => item.frameId === id);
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
    button.disabled = busy || editingFrame === id;
    button.addEventListener('click', () => {
      if (busy || work(id).draft || editingFrame === id) return;
      fillPolicyEditor(item.input);
      newPolicyFrame = undefined;
      editingFrame = id;
      openTab('policy');
      ui['policy-editor'].elements.namedItem('scenario').focus();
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
  const id = selected;
  const origin = work(id).sourcePolicy;
  ui['origin-policy-card'].hidden = !origin;
  ui['origin-policy-version'].textContent = origin ? origin.title + ' · ' + origin.digest.slice(0, 12) : '';
  const entry = workflowForScreen(id);
  ui['workflow-policy-chat'].hidden = !entry;
  if (entry) ui['workflow-policy-chat'].href = workflowConversationLink(entry);
  const request = policyRequest?.frameId === id ? policyRequest : undefined;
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
    unavailable: '현재 화면 버전에서 시나리오를 열지 못했습니다.',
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
  const registered = reviewPrototypeFor(selected);
  const workflow = workflowForScreen(selected);
  const hasWorkflow = renderWorkflowPrototypePanel(workflow);
  const handoffReviewable = selected === handoffFrameId && approved(selected);
  const available = Boolean(scenario || approvedRun || registered || hasWorkflow || handoffReviewable);
  ui['prototype-options'].hidden = !scenario;
  ui['prototype-empty'].hidden = available;
  ui['review-prototype'].hidden = !registered;
  ui['policy-prototype'].hidden = !registered;
  ui['review-prototype-label'].textContent = registered?.label ?? '';
  ui['review-prototype-status'].textContent = approved(selected) ? '승인된 정책과 일치' : '현재 초안과 일치';
  ui['review-prototype-detail'].textContent = registered ? '정책 버전 ' + registered.digest.slice(0, 8) + ' · ' + new URL(registered.url).origin : '';
  ui['open-review-prototype'].disabled = !registered;
  ui['approved-prototype'].hidden = !approvedRun;
  const responseReview = approvedRun && work(selected).review?.digest === work(selected).draft.digest;
  ui['approved-prototype-status'].textContent = responseReview ? '같은 대화의 질문과 최종 답변을 확인했습니다.' :
    '프로토타입 미검수 · 승인 정책의 메시지와 응답을 확인합니다.';
  const areaPicker = ui['design-preview-area'];
  areaPicker.hidden = designChoices.length < 2;
  areaPicker.replaceChildren(...designChoices.map(editor => new Option(editor.label, editor.designRevision)));
  areaPicker.value = designEditor?.designRevision ?? '';
  ui['design-preview-status'].textContent = editPreviewState(design);
  ui['design-preview-status'].toggleAttribute('data-available', hasDesign);
  ui['design-preview-description'].textContent = hasDesign
    ? designEditor.label + ' · ' + designPropertyLabel(designEditor.property) + ' · 기준 화면 ' +
      designBaselineValue(designEditor) + 'px · 편집 시안 ' + designEditor.spacing[designSpacing] + 'px'
    : '';
  ui['design-preview-description'].hidden = !hasDesign;
  ui['design-preview-actions'].hidden = !hasDesign;
  ui['view-design'].hidden = designOpen;
  ui['close-design'].hidden = !designOpen;
  ui['view-design'].disabled = busy;
  ui['edit-design-preview'].disabled = busy;
  ui.scenario.hidden = ui['scenario-label'].hidden = scenarios.length < 2;
  ui['scenario-name'].hidden = scenarios.length !== 1;
  ui['scenario-name'].textContent = scenario?.title ?? '';
  ui['prototype-policy-name'].textContent = scenario?.policyTitle ?? '';
  ui['prototype-running'].hidden = !running;
  ui['close-example'].hidden = !running;
  ui['run-example'].hidden = running && activeExample.scenario === scenario.id;
  ui['run-example'].disabled = busy || !scenario;
  ui.review.disabled = busy;
  ui['handoff-review'].hidden = !handoffReviewable;
  ui['handoff-review-open'].disabled = busy;
  const reviewRecord = handoffReviewable ? work(selected).handoffReview : undefined;
  ui['handoff-review-record'].hidden = !reviewRecord;
  ui['handoff-review-record'].textContent = reviewRecord
    ? '수동 확인 기록 · ' + formatReviewTime(reviewRecord.at) +
      (reviewRecord.observed ? ' · ' + reviewRecord.observed : '')
    : '';
  ui['overview-prototype-status'].textContent = available ? '확인 가능' : '미등록';
  ui['overview-prototype-status'].toggleAttribute('data-available', available);
  ui['overview-prototype-summary'].textContent = hasWorkflow ? workflowPrototypeStatus(workflow) :
    scenarios.length ? '합성 동작 · ' + scenarios.length + '개 시나리오' :
    approvedRun ? ui['approved-prototype-status'].textContent :
    registered ? '개발자가 등록한 로컬 프로토타입' :
    handoffReviewable ? '전달용 프로토타입 수동 확인' : '';
  ui['overview-prototype-summary'].hidden = !available;
  ui['open-prototype'].hidden = !available;
}

function renderFrame() {
  const frame = frames.get(selected);
  if (!frame) return;
  updatePanelHeading();
  ui['screen-notes'].textContent = frame.notes;
  ui['screen-size'].textContent = frame.gap ? '화면 캡처 없음 · ' + frame.gap : frame.width + ' × ' + frame.height;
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
  renderCreationControls();
  const id = policyTarget();
  const frame = frames.get(id);
  const record = work();
  const draft = record.draft;
  const valid = currentDraft();
  const editing = Boolean(frame && editingFrame === id);
  const confirmed = approved();
  const rejected = declined();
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
  ui['open-policy'].textContent = policyCount ? '정책 보기' : selectedWork.draft ? '정책 초안 보기' : '이 화면의 정책 만들기';
  const html = frames.get(selected)?.html;
  ui['edit-screen'].hidden = !html && (!frameEditor || selected !== frameEditor.frameId);
  ui['edit-screen'].textContent = html ? '섹션 수정' : 'AI로 화면 수정';
  ui['edit-screen'].disabled = busy;
  ui['edit-screen'].setAttribute('aria-pressed', String(Boolean(screenEditing)));
  ui['no-linked-policy'].hidden = Boolean(framePolicies(id).length || activePolicy(id) || record.sourcePolicy || editing || draft || selectedWork.draft);
  ui['policy-editor'].hidden = !editing;
  ui['save-policy-draft'].disabled = busy;
  ui['edit-policy-draft'].hidden = !draft?.input || confirmed || editing;
  ui['write-with-ai'].disabled = !frame || busy;
  ui['write-manually'].disabled = !frame || busy;
  renderContext();
  if (tab === 'policy') renderPolicy();
  renderPrototype();
  if (tab === 'screen') productTests.renderOverview();
  renderComposer();
  renderWorkflowDialog();
  syncPolicyDraft();
  const staleLink = changedReviewLink(id);
  ui['read-draft'].hidden = !valid || confirmed || rejected || editing || staleLink;
  ui['read-draft'].disabled = busy;
  ui['draft-policy-title'].textContent = draft?.title ?? '';
  ui['policy-status'].textContent = confirmed ? '승인된 정책' : rejected ? '거절됨' : valid ? '승인 대기 · ' + draft.digest.slice(0, 12) : '화면 버전 변경';
  ui['policy-status'].toggleAttribute('data-approved', confirmed);
  ui.previous.hidden = !record.previous;
  setInlinePolicy('previous-source', record.previous);
  ui['review-note'].textContent = draft && !valid ? '화면 버전이 변경됐습니다. 현재 정책을 다시 검토해 주세요.' : '';
  ui['policy-link-change'].hidden = !staleLink;
  ui['current-version-link'].hidden = !staleLink || !valid;
  if (staleLink && valid) {
    ui['current-version-link'].href = workflowDraftLink(id);
    ui['current-version-link'].textContent = '현재 버전 검토 · ' + draft.digest.slice(0, 12);
  }
  const historyLink = ui['review-history'];
  historyLink.hidden = !(record.approved || record.active?.approved || record.approvalHistory?.length);
  historyLink.href = '/p/' + (projectPath.split('/')[2] || 'unad-agent') + '/settings#project-approvals';
  ui['policy-records'].hidden = historyLink.hidden && !confirmed && !record.previous;
  ui['send-development-request'].hidden = !frame;
  ui['send-development-request'].disabled = busy;
  ui['spec-components'].replaceChildren();
  const specifications = new Map((project?.components ?? []).filter(entry => entry.frames.includes(selected))
    .map(entry => [entry.title, entry.catalog]));
  if (frames.get(selected)?.component) specifications.set('제품 컴포넌트', frames.get(selected).component);
  if (draft?.manifest?.token) {
    if (![...specifications.values()].includes(draft.manifest.component)) specifications.set('공용 컴포넌트', draft.manifest.component);
    specifications.set('디자인 기준', draft.manifest.token);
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
    .filter(([, item]) => item.draft || item.links?.length).map(([id, item]) => [id, approved(id) ? '정책 승인' :
      item.active || framePolicies(id).length ? '정책 연결' : '정책 초안'])) });
}

async function perform(text, action) {
  if (busy) return;
  busy = true;
  if (conversationLibrary) ui['conversation-library-new'].disabled = true;
  notice(text, false, true);
  renderWork();
  try { await action(); }
  catch (error) { notice(error.message, true); }
  finally {
    busy = false;
    renderWork();
    if (ui['conversation-list'].matches(':popover-open')) renderConversationList();
    if (conversationLibrary) {
      renderConversationLibraryDetail();
      renderConversationLibrary();
    }
    recordReview();
  }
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
      ready: 'AI 연결됨', 'signed-out': 'Codex 로그인 필요', 'not-installed': 'Codex 설치 필요',
      'unsupported-account': 'ChatGPT 구독 로그인 필요', empty: '사용할 AI 모델 없음', unavailable: 'AI 연결 확인 필요',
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
  const entry = currentConversation();
  if (ui.message.value.trim() && conversationWorkflow(entry)) workflowPanels.set(entry.id, false);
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
  if (workspace.hasAttribute('data-properties')) ui['screen-title'].focus({ preventScroll: true });
});
ui['properties-close'].addEventListener('click', () => {
  setProperties(false);
  ui[tab === 'ai' ? 'ai-toggle' : 'properties-toggle'].focus({ preventScroll: true });
});
function openDialogue() {
  if (target || !restoreConversation()) openTab('ai');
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
    fillPolicyEditor(input);
    newPolicyFrame = undefined;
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

function openRequestedPolicy(request) {
  const { frameId } = request;
  if (!frames.has(frameId)) return;
  if (screenEditing) exitScreenEdit(true, false);
  policyRequest = request;
  if (selected !== frameId) {
    select(frameId);
    boardAction('workspace:show-screen', { id: frameId });
  }
  const url = new URL(location.href);
  url.searchParams.set('screen', frameId);
  url.searchParams.set('panel', 'policy');
  url.searchParams.set('policy-request', request.id);
  url.searchParams.delete('conversation');
  url.searchParams.delete('draft');
  history.replaceState(null, '', url);
  openTab('policy');
  ui['policy-request-context'].scrollIntoView({ block: 'nearest' });
  ui['policy-request-context'].focus({ preventScroll: true });
}

function restorePolicyRequest(frameId) {
  const id = pageParams.get('policy-request');
  if (!id) return;
  const record = work(frameId);
  policyRequest = [record.screenEdit, ...(record.screenEditArchive ?? [])].flatMap(edit => edit?.history ?? [])
    .map(message => message.policyRequest).find(request => request?.id === id && request.frameId === frameId);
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
  const refs = chatReferences(id);
  if (!selected || selected === id || refs.includes(selected) || refs.length >= 5) return;
  referenceFrames.set(conversationKey(id, false), [...refs, selected]);
  renderWork();
});
ui['switch-target'].addEventListener('click', () => {
  if (!selected || busy) return;
  saveHistoryPosition();
  target = selected;
  activeConversationId = undefined;
  rememberConversation('screen:' + target, target);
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
  const id = chatWork(frameId).history.at(-1)?.recommendedPolicyId;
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
  revisionBases.set(conversationKey(id, false), base);
  target = id;
  reviewFrame = undefined;
  openTab('ai');
  messageGuide = '이 정책에서 바꿀 조건이나 기대 결과를 알려 주세요.';
  renderComposer();
  ui.message.focus({ preventScroll: true });
});
ui['clear-base'].addEventListener('click', () => {
  revisionBases.set(conversationKey(dialogueTarget(), false), null);
  renderComposer();
});
ui['cancel-policy-editor'].addEventListener('click', () => {
  editingFrame = undefined;
  newPolicyFrame = undefined;
  renderWork();
});
function policyInput(form) {
  return Object.fromEntries(Array.from(new FormData(form), ([name, value]) => [name, singleLine(value)]));
}
ui['policy-editor'].addEventListener('submit', event => {
  event.preventDefault();
  const frameId = policyTarget();
  if (editingFrame !== frameId) return;
  const createOnly = newPolicyFrame === frameId;
  const input = policyInput(event.currentTarget);
  void perform('정책 초안을 저장하고 있습니다.', async () => {
    state = await request('/api/draft', { frameId, input, ...(createOnly && { createOnly }) });
    if (editingFrame === frameId) editingFrame = newPolicyFrame = undefined;
    if (createOnly && work(frameId).draft?.digest) {
      location.assign(projectUrl('/?' + new URLSearchParams({ screen: frameId, panel: 'policy', draft: work(frameId).draft.digest })));
      return;
    }
    notice('이 화면의 정책 초안을 저장했습니다.');
  });
});
ui['write-with-ai'].addEventListener('click', () => {
  const frameId = selected;
  if (!frameId || busy) return;
  const begin = () => {
    target = frameId;
    reviewFrame = undefined;
    const request = policyRequest?.frameId === frameId ? policyRequest : undefined;
    if (request) dialogueArea = request.area && { ...request.area, frameId };
    openTab('ai');
    if (request && !work(frameId).draft && !ui.message.value.trim()) {
      ui.message.value = request.text;
      ui.message.dispatchEvent(new Event('input', { bubbles: true }));
    }
    ui.message.focus({ preventScroll: true });
  };
  // A chat that belongs to another screen or the project must never carry this screen's policy work.
  if (currentConversation(frameId)) return begin();
  let opened = false;
  void perform('', async () => {
    const result = await request('/api/conversations', { frameId });
    state = result.state;
    opened = activateConversation(result.conversationId, true);
  }).then(() => {
    if (opened && dialogueTarget() === frameId && conversationActive()) begin();
  });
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
  notice('선택한 화면에서 프로토타입을 엽니다.');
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
  if (activeDesign) boardAction('workspace:design-open', { id: selected, designRevision: designPreviewRevision });
});
ui['close-design'].addEventListener('click', () => boardAction('workspace:design-close', { id: selected }));
ui['edit-design-preview'].addEventListener('click', () => {
  const editor = frameEditors.find(item => item.frameId === selected && item.designRevision === ui['design-preview-area'].value);
  if (editor) startScreenEdit(undefined, editor, { preselect: true });
});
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
    const { cancelled } = await request('/api/dialogue/cancel', {
      frameId: pending.frameId, dialogueId: pending.id, conversationId: pending.conversationId,
    });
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
  const conversationId = editing ? undefined : currentConversation(frameId)?.id;
  const files = intent === 'chat' && !areaRequest ? attachmentDrafts.get(key) ?? [] : [];
  if (busy || openingAreaRequest || !ready || !frameId || (composingMessage && !text && !files.length) ||
      (editing && (!screenEditing?.selected || frameId !== editor?.frameId))) return;
  const dialogueId = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
  const pending = dialoguePending = { id: dialogueId, key, frameId, conversationId, intent, text,
    createdAt: new Date().toISOString(), cancelling: false, attachments: files };
  dialogueFeedback.delete(key);
  if (!editing) attachmentNotices.delete(key);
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
          { attachments, references: chatReferences(frameId), basePolicyId: chatBase(frameId)?.id ?? null };
        result = await request('/api/dialogue', { dialogueId, text, intent, model, frameId, conversationId, screenSelection, ...context });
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
        attachmentDrafts.delete(key);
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
// A current, pending, matching ?draft= link opens the reading surface once; it never approves.
function openLinkedReview(frameId) {
  if (!/^[a-f0-9]{64}$/.test(reviewLinkDigest ?? '') || changedReviewLink(frameId)) return;
  const { draft } = work(frameId);
  if (!draft || draft.digest !== reviewLinkDigest || !currentDraft(frameId) || approved(frameId) || declined(frameId)) return;
  queueMicrotask(() => inspectDraft(frameId, false, ui['read-draft']));
}
async function inspectDraft(frameId, inReview = false, documentTrigger) {
  const { draft } = work(frameId);
  if (busy || !draft || !currentDraft(frameId) || approved(frameId) || declined(frameId) || changedReviewLink(frameId)) return;
  const showDocument = viewed => {
    if (documentTrigger && tab === 'policy' && policyTarget() === frameId && !ui['gherkin-document'].open) {
      openPolicyDocument(draft.title, viewed.source, documentTrigger, viewed);
    }
  };
  if (!documentTrigger && inspectionFor(frameId)) return;
  const revision = state.revision;
  inspectionFailure = undefined;
  let read;
  await perform('', async () => {
    try {
      const viewed = await request('/api/inspect-draft', { frameId, digest: draft.digest });
      inspection = read = { ...viewed, frameId, revision, digest: draft.digest };
    } catch (error) {
      if (!inReview) throw error;
      const message = error instanceof TypeError ? '연결을 확인한 뒤 정책을 다시 열어 주세요.' : error.message;
      inspectionFailure = { frameId, revision, digest: draft.digest, message };
    }
  });
  if (read && inspectionFor(frameId) === read) showDocument(read);
}
ui['read-draft'].addEventListener('click', event => void inspectDraft(policyTarget(), false, event.currentTarget));
ui['open-draft-policy-document'].addEventListener('click', event => {
  openPolicyDocument(work().draft?.title, viewableDraftSource(), event.currentTarget);
});
ui['open-linked-policy-document'].addEventListener('click', event => {
  const policy = readingPolicy();
  if (policy) openPolicyDocument(policy.title, policy.markdown, event.currentTarget);
});
ui['open-origin-policy'].addEventListener('click', event => {
  const origin = work(policyTarget()).sourcePolicy;
  if (origin) openPolicyDocument(origin.title, origin.source, event.currentTarget);
});
function productTestTargets(frameId) {
  if (!frames.has(frameId)) return [];
  const record = work(frameId);
  const workspacePolicy = currentDraft(frameId) ? { policyId: 'workspace:draft', digest: record.draft.digest } :
    record.active?.draft && { policyId: 'workspace:approved', digest: record.active.draft.digest };
  return [
    ...(workspacePolicy ? [{ frameId, ...workspacePolicy }] : []),
    ...framePolicies(frameId).map(({ id }) => ({ frameId, policyId: id })),
  ];
}

const productTests = setupProductTests({
  dialog: ui['implementation-dialog'], openButton: ui['open-product-tests'], closeButton: ui['close-implementation'],
  overviewStatus: ui['overview-product-tests'], status: ui['implementation-status'],
  runStatus: ui['implementation-run-status'], evidence: ui['implementation-evidence'],
  loadReport: (target, signal) => request('/api/policy-implementation', target, signal),
  runScenario: (target, signal) => request('/api/policy-implementation/run', target, signal),
  targets: () => productTestTargets(selected), revision: () => state.revision,
  isScreenTab: () => tab === 'screen', projectId: () => activeProjectId, formatTime: formatReviewTime,
});

ui['open-linked-implementation'].addEventListener('click', () => {
  const frameId = policyTarget();
  const record = work(frameId);
  const accepted = approved(frameId) ? record.draft : record.active?.draft;
  void productTests.open([{ frameId, policyId, digest: accepted?.digest }]);
});
ui['open-draft-implementation'].addEventListener('click', () => {
  const frameId = policyTarget();
  void productTests.open([{ frameId, policyId: 'workspace:draft', digest: work(frameId).draft?.digest }]);
});
ui['retry-ai-source'].addEventListener('click', () => inspectDraft(dialogueTarget(), true));
ui['ai-source-expand'].addEventListener('click', event => {
  openPolicyDocument(ui['ai-draft-title'].textContent, viewableDraftSource(dialogueTarget()), event.currentTarget);
});
for (const mode of ['changes', 'source', 'preview']) {
  ui['ai-show-' + mode].addEventListener('click', () => {
    reviewMode = mode;
    renderComposer();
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
  runExample(scenario, frameId);
});
ui['ai-revise'].addEventListener('click', () => {
  const id = dialogueTarget();
  const base = approved(id) ? activePolicy(id) : work(id).draft?.base;
  if (base) revisionBases.set(conversationKey(id, false), base);
  setDraftReview(false);
  messageGuide = '초안에서 수정할 부분을 적어 주세요.';
  renderComposer();
  ui.message.focus({ preventScroll: true });
});

function approveDraft(frameId) {
  const digest = work(frameId).draft?.digest;
  const viewed = inspectionFor(frameId);
  if (!digest || !viewed || declined(frameId) || changedReviewLink(frameId)) return;
  void perform('선택한 화면의 정책을 승인하고 있습니다.', async () => {
    state = await request('/api/approve', { digest, frameId, inspection: viewed.inspection });
    notice('이 화면에 승인한 정책을 연결했습니다.');
  });
}

ui['ai-approve'].addEventListener('click', () => approveDraft(dialogueTarget()));

const developmentDialog = ui['development-request-dialog'];
function developmentStatus(message, error = false) {
  const status = ui['development-request-status'];
  status.textContent = message;
  status.classList.toggle('error', error);
  status.hidden = !message;
}

function renderDevelopmentChannel(session) {
  const channel = ui['development-request-channel'].value;
  const github = channel === 'github';
  const file = channel === 'file';
  const { brief, frame, digest, projectName, repository } = session;
  const ready = Boolean(brief);
  const hasGitHubPrototype = session.frameId === handoffFrameId;
  const receipt = channel === 'inbox' && session.receipt;
  ui['development-request-facts'].hidden = false;
  ui['development-request-project'].textContent = github ? repository || '저장소 연결 대기' : file ? '이 기기' : projectName + ' 수신함';
  ui['development-request-repository'].textContent = repository || '미연결';
  ui['development-request-screen'].textContent = brief?.screen.title ?? frame.title;
  ui['development-request-build'].textContent = (brief?.build.commit ?? frame.commit ?? frame.artifact ?? '').slice(0, 12) || '미확인';
  ui['development-request-digest'].textContent = digest || '아직 작성하지 않음';
  ui['development-request-verification'].textContent = github && hasGitHubPrototype
    ? '전달용 수동 확인 · 현재 버전 확인 후 포함' : '전달용 수동 확인 미포함';
  ui['development-request-requirements'].textContent = !session.approved ? '현재 정책 버전 승인' : github ?
    '비공개 GitHub 저장소 연결과 현재 버전의 전달용 수동 확인' :
    file ? '현재 승인 정책의 개발 요청 JSON' : '현재 승인본 · 수신함 접수 후 요청 상세에서 추적';
  ui['development-request-actions'].hidden = false;
  ui['development-request-policy-link'].hidden = session.approved;
  ui['development-request-policy-link'].href = session.reviewLink ?? workflowDraftLink(session.frameId);
  ui['development-request-send'].hidden = !ready || github || file || Boolean(receipt);
  ui['development-request-github'].hidden = !ready || !github;
  ui['development-request-github'].disabled = !hasGitHubPrototype || !repository;
  ui['development-request-download'].hidden = !ready || !file;
  ui['development-request-receipt'].hidden = !receipt;
  if (github && ready && !hasGitHubPrototype) developmentStatus('이 화면에는 GitHub 전달용 오프라인 프로토타입이 연결돼 있지 않습니다.');
  else if (github && ready && !repository) developmentStatus('프로젝트 설정에서 비공개 GitHub 저장소를 연결해 주세요.');
  else if (session.error) developmentStatus(session.error, true);
  else if (session.loading) developmentStatus('개발 요청을 불러오고 있습니다.');
  else developmentStatus('');
}

function showDevelopmentReceipt(session, receipt) {
  session.receipt = receipt;
  ui['development-request-id'].textContent = receipt.id;
  ui['development-request-details'].href = projectUrl('/work?' + new URLSearchParams({ request: receipt.id }));
  ui['development-request-receipt-note'].textContent = session.codexEnabled
    ? '개발 승인 상태는 요청 상세에서 확인하세요.'
    : '같은 프로젝트에 연결된 코딩 에이전트에서 열 수 있습니다.';
  renderDevelopmentChannel(session);
  ui['development-request-details'].focus({ preventScroll: true });
}

async function handleDevelopmentError(session, error) {
  if (developmentRequestSession !== session) return;
  session.loading = false;
  session.error = error.message;
  if (error.status !== 409) {
    renderDevelopmentChannel(session);
    return;
  }
  session.approved = false;
  session.brief = undefined;
  ui['development-request-policy'].hidden = true;
  const params = new URLSearchParams({ screen: session.frameId, panel: 'policy' });
  session.reviewLink = projectUrl('/?' + params);
  renderDevelopmentChannel(session);
  try {
    const { review } = await request('/api/agent-review?' + new URLSearchParams({ screen: session.frameId }));
    if (developmentRequestSession !== session || !review?.digest) return;
    params.set('draft', review.digest);
    session.digest = review.digest;
    session.reviewLink = projectUrl('/?' + params);
    renderDevelopmentChannel(session);
  } catch { /* The policy panel can resolve the latest version on navigation. */ }
}

async function openDevelopmentRequest(frameId, trigger) {
  const frame = frames.get(frameId);
  if (!frame) return;
  const digest = work(frameId).draft?.digest;
  const session = developmentRequestSession = {
    frameId, frame, digest, trigger, approved: Boolean(approved(frameId)),
    projectName: ui['project-select'].selectedOptions[0]?.textContent ?? project?.name ?? '프로젝트',
    repository: ui['project-repository'].title || null,
  };
  session.loading = session.approved;
  ui['development-request-channel'].value = 'inbox';
  ui['development-request-policy'].hidden = true;
  renderDevelopmentChannel(session);
  developmentDialog.showModal();
  if (!session.approved) return;
  try {
    const { brief, version, codexEnabled, request: sent } = await request('/api/development-request-preview', { frameId, digest });
    if (developmentRequestSession !== session) return;
    Object.assign(session, { brief, version, codexEnabled, projectId: brief.project.id,
      projectName: brief.project.name, repository: brief.repository, loading: false });
    ui['development-request-policy-title'].textContent = brief.title;
    ui['development-request-gherkin'].textContent = brief.gherkin;
    ui['development-request-policy'].hidden = false;
    if (sent) showDevelopmentReceipt(session, sent);
    else renderDevelopmentChannel(session);
  } catch (error) {
    await handleDevelopmentError(session, error);
  }
}

ui['send-development-request'].addEventListener('click', event => openDevelopmentRequest(policyTarget(), event.currentTarget));
ui['ai-send-development-request'].addEventListener('click', event => openDevelopmentRequest(dialogueTarget(), event.currentTarget));
ui['development-request-channel'].addEventListener('change', () => {
  if (developmentRequestSession) renderDevelopmentChannel(developmentRequestSession);
});
ui['development-request-close'].addEventListener('click', () => developmentDialog.close());
developmentDialog.addEventListener('cancel', event => {
  if (developmentRequestSession?.sending) event.preventDefault();
});
developmentDialog.addEventListener('close', () => {
  const trigger = developmentRequestSession?.trigger;
  developmentRequestSession = undefined;
  if (!ui['handoff-dialog'].open) trigger?.focus({ preventScroll: true });
});
ui['development-request-send'].addEventListener('click', async () => {
  const session = developmentRequestSession;
  if (!session?.version || session.sending || session.receipt || ui['development-request-channel'].value !== 'inbox') return;
  const { frameId, digest, version } = session;
  session.sending = true;
  const controls = ['send', 'close', 'channel'].map(id => ui['development-request-' + id]);
  for (const control of controls) control.disabled = true;
  developmentStatus('프로젝트 수신함에 보내고 있습니다.');
  try {
    const result = await request('/api/development-request-send', { frameId, digest, version });
    state = result.state;
    showDevelopmentReceipt(session, result.request);
    renderWork();
  } catch (error) {
    await handleDevelopmentError(session, error);
  } finally {
    session.sending = false;
    for (const control of controls) control.disabled = false;
  }
});
ui['development-request-copy'].addEventListener('click', async event => {
  const session = developmentRequestSession;
  if (!session?.receipt) return;
  const prompt = 'Policy Canvas의 ' + session.projectId + ' 프로젝트에서 개발지시서 ' + session.receipt.id +
    (session.codexEnabled ? '의 개발 승인을 policy_canvas_confirm_development_request 도구로 요청해 주세요.' :
      '를 열고, 승인 정책과 화면 버전을 확인해 주세요.');
  try {
    await copyText(prompt, event.currentTarget);
    if (developmentRequestSession === session) developmentStatus('에이전트에 붙여넣을 문구를 복사했습니다.');
  } catch {
    if (developmentRequestSession === session) developmentStatus('문구를 복사하지 못했습니다. 개발지시서 ID를 복사해 주세요.', true);
  }
});

ui['development-request-download'].addEventListener('click', () => {
  const session = developmentRequestSession;
  if (!session?.brief || session.sending || ui['development-request-channel'].value !== 'file') return;
  const { frameId, digest } = session;
  void perform('', async () => {
    try {
      const output = await request('/api/export-request', { digest, frameId });
      if (developmentRequestSession !== session) return;
      const url = URL.createObjectURL(new Blob([JSON.stringify(output, null, 2) + '\n'], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'development-request-' + frameId + '-' + digest.slice(0, 8) + '.json';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      developmentStatus(link.download + ' 다운로드를 시작했습니다. 외부 수신 상태는 확인할 수 없습니다.');
    } catch (error) {
      await handleDevelopmentError(session, error);
    }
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
        ? ['포함', formatReviewTime(preview.review.at), preview.review.observed].filter(Boolean).join(' · ') : '미포함';
      ui['handoff-policy-title'].textContent = preview.title ?? '';
      setInlinePolicy('handoff-gherkin', preview.gherkin);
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

ui['development-request-github'].addEventListener('click', () => {
  const target = developmentRequestSession;
  if (!target?.brief || target.frameId !== handoffFrameId || !target.repository || busy) return;
  if (!approved(target.frameId) || target.digest !== work(target.frameId).draft.digest) {
    void handleDevelopmentError(target, { status: 409, message: '변경된 정책 버전을 다시 확인해 주세요.' });
    return;
  }
  const { frameId, digest, trigger } = target;
  const session = handoffSession = { frameId, digest, sending: false, trigger };
  developmentDialog.close();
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
      const tracking = document.createElement('a');
      tracking.href = projectUrl('/work#requests');
      tracking.textContent = '개발 요청 보기';
      links.append(tracking);
      ui['handoff-result'].append(links);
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
    'handoff-policy-title', 'handoff-file-count']) ui[id].textContent = '';
  setInlinePolicy('handoff-gherkin');
  ui['handoff-files'].replaceChildren();
  ui['handoff-result'].replaceChildren();
  ui['handoff-result'].hidden = true;
  handoffStatus('');
  (trigger?.isConnected ? trigger : ui['send-development-request']).focus({ preventScroll: true });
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
  setInlinePolicy('handoff-review-gherkin', record.draft.source);
  ui['handoff-review-observed'].value = '';
  ui['handoff-review-frame'].hidden = true;
  ui['handoff-review-frame'].src = 'about:blank';
  ui['handoff-review-finish'].disabled = true;
  ui['handoff-review-cancel'].disabled = false;
  handoffReviewStatus('검수할 화면을 준비하고 있습니다.');
  ui['handoff-review-dialog'].showModal();
  ui['handoff-review-observed'].focus({ preventScroll: true });
  void perform('', async () => {
    try {
      const started = await request('/api/handoff-review-start', { frameId, digest });
      if (handoffReviewSession !== session) return;
      session.token = started.token;
      const source = reviewFrameSource(started.frame);
      if (!source) return handoffReviewStatus('검수할 화면을 찾지 못했습니다.', true);
      ui['handoff-review-frame'].src = source;
      ui['handoff-review-frame'].hidden = false;
      handoffReviewStatus('프로토타입의 동작을 확인하고 확인한 결과를 적어 주세요.');
    } catch (error) {
      if (handoffReviewSession === session) handoffReviewStatus(error.message || '검수할 화면을 열지 못했습니다.', true);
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
  handoffReviewStatus('전달용 수동 확인을 저장하고 있습니다.');
  void perform('', async () => {
    try {
      state = await request('/api/handoff-review-finish',
        { frameId: session.frameId, digest: session.digest, token: session.token, observed });
      if (handoffReviewSession !== session) return;
      notice('전달용 프로토타입 수동 확인을 기록했습니다.');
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
  setInlinePolicy('handoff-review-gherkin');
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
    notice('프로토타입에 확인용 메시지를 보내고 응답이 끝날 때까지 기다려 주세요.');
  });
});

function recordReview() {
  if (busy || !reportedPass || reportedPass !== currentRun?.token) return;
  const { token, frameId } = currentRun;
  reportedPass = undefined;
  void perform('검수 결과를 저장하고 있습니다.', async () => {
    state = await request('/api/review', { token, frameId });
    notice('프로토타입 응답 확인을 기록했습니다.');
  });
}

function loadComposer() {
  ui.message.value = messageDrafts.get(conversationKey()) ?? '';
  messageGuide = screenEditing ? designPropertyLabel(screenEditing.editor.property) + ' 변경을 설명해 주세요.' :
    isProjectPolicyConversation(currentConversation()) ? '정할 정책이나 다음 작업을 AI에게 설명해 주세요.' : defaultMessageGuide;
}

function select(id) {
  if (!frames.has(id) || id === selected) return;
  selected = id;
  if (!conversationLibrary) {
    const libraryUrl = projectUrl('/conversations?' + new URLSearchParams({ screen: id }));
    ui['conversation-library-full'].href = libraryUrl;
  }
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
  if (!boardVisible || !selected) return;
  if (frames.get(selected)?.html) {
    boardAction('workspace:html-open', { id: selected });
  } else if (selected === areaInspectionFrame) {
    boardAction('workspace:pm-open', { id: selected, mode: 'inspect' });
  }
}

function compact(value) {
  document.body.toggleAttribute('data-compact', Boolean(value));
  if (!value) setProperties(false);
  else updatePanelControls();
}

board.addEventListener('load', () => boardAction('workspace:ping'));
const canvasFiles = setupCanvasFiles({
  picker: ui['canvas-file-picker'], uploadButton: ui['canvas-file-upload'], emptyState: ui['frame-empty'], board,
  rules: { accept: canvasFileAccept, limit: attachmentLimit, bytes: attachmentBytes, format: canvasFileFormat },
  canUpload: () => Boolean(requestKey) && !busy,
  canStartDraft: id => Boolean(state.canvasFiles?.[id]) && !busy,
  perform, notice, boardAction,
  uploadFiles: input => request('/api/canvas-files', input),
  createDraft: (id, purpose) => request('/api/conversations', { start: 'project-policy', canvasFileId: id, canvasFilePurpose: purpose }),
  setState: next => { state = next; },
  openConversation: entry => location.assign(conversationLocation(entry)),
});

addEventListener('message', event => {
  if (event.source !== board.contentWindow || event.origin !== location.origin) return;
  const item = event.data;
  switch (item?.type) {
    case 'board:files-dropped': canvasFiles.upload(item); break;
    case 'board:draft-from-file': canvasFiles.startDraft(item.id, item.purpose); break;
    case 'board:ready':
      if (!Array.isArray(item.frames)) return;
      frames.clear();
      for (const frame of item.frames) frames.set(frame.id, frame);
      compact(item.compact);
      if (!frames.has(selected)) selected = undefined;
      select(item.selected);
      if (!frames.size) {
        clearTimeout(boardTimer);
        if (Object.keys(state.canvasFiles ?? {}).length) {
          resetEmptyStart();
          ui['frame-empty'].hidden = true;
        } else showEmptyStart('보드가 비어 있습니다.', { create: Boolean(screenAuthoring) });
        renderWork();
      }
      if (reviewLinkScreen && !reviewLinkHandled) {
        reviewLinkHandled = true;
        if (selected === reviewLinkScreen) {
          restorePolicyRequest(selected);
          openTab('policy');
          openLinkedReview(selected);
        }
        else notice('검수 링크에서 지정한 화면을 찾지 못했습니다.', true, true);
      }
      ui.zoom.value = item.zoom || '—';
      renderCreationControls();
      break;
    case 'board:visible':
      clearTimeout(boardTimer);
      if (frames.size || Object.keys(state.canvasFiles ?? {}).length) {
        resetEmptyStart();
        ui['frame-empty'].hidden = true;
      }
      if (!boardVisible) {
        boardVisible = true;
        if (!reviewLinkScreen && openDialogueOnLoad && selected && !restoreConversation()) openTab('ai');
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
      if (frames.get(item.frameId)?.html && ['padding-block', 'padding-block-start'].includes(item.automaticEdit?.property) &&
          Number.isFinite(item.automaticEdit.baselinePx)) {
        selectedArea.automaticEdit = item.automaticEdit;
      }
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
      notice('현재 화면에서 편집 시안을 열지 못했습니다.', true);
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
      if (item.designRevision && item.designRevision === screenEditing?.editor.designRevision) {
        if (item.switchingScreen && screenEditWork()?.history.some(message => message.policyRequest)) {
          screenEditing.selected = false;
          renderComposer();
        } else exitScreenEdit(false);
      }
      break;
    case 'board:edit-unavailable':
      if (item.designRevision && item.designRevision === screenEditing?.editor.designRevision) {
        notice('선택 영역과 디자인 규칙이 현재 화면 버전에서 일치하지 않습니다.', true);
      }
      break;
    case 'board:screens':
      ui['screens-toggle'].setAttribute('aria-expanded', String(item.open));
      if (!item.open && item.restoreFocus) ui['screens-toggle'].focus({ preventScroll: true });
      break;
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

function resetEmptyStart() {
  emptyStartToken++;
  for (const id of ['frame-start-actions', 'frame-connect-build', 'frame-create-screen', 'frame-start-policy', 'frame-start-error']) ui[id].hidden = true;
}

function canvasLoadError(message) {
  clearTimeout(boardTimer);
  resetEmptyStart();
  ui['frame-message'].textContent = message;
  ui['frame-retry'].hidden = false;
  ui['frame-list'].hidden = !project?.canvas;
  ui['frame-empty'].hidden = false;
}

// Known empty states: no build connected, or a healthy board with zero frames.
function showEmptyStart(message, { connect = false, create = false } = {}) {
  clearTimeout(boardTimer);
  resetEmptyStart();
  ui['frame-message'].textContent = message;
  ui['frame-retry'].hidden = true;
  ui['frame-list'].hidden = true;
  ui['frame-create-screen'].hidden = !create;
  ui['frame-connect-build'].hidden = !connect;
  ui['frame-start-policy'].hidden = create && !connect;
  ui['frame-start-policy'].className = connect || create ? 'secondary' : 'primary';
  ui['frame-start-actions'].hidden = false;
  ui['frame-empty'].hidden = false;
}

async function showMissingBuild(projectId) {
  resetEmptyStart();
  ui['frame-message'].textContent = '연결할 화면 빌드를 확인하고 있습니다.';
  ui['frame-retry'].hidden = true;
  ui['frame-list'].hidden = true;
  const token = emptyStartToken;
  let candidates = false;
  try {
    const response = await fetch('/api/projects/' + encodeURIComponent(projectId) + '/settings', {
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error('settings');
    const settings = await response.json();
    candidates = Array.isArray(settings.builds) && settings.builds.length > 0;
  } catch { /* candidates unknown: the policy-only start stays the only action */ }
  if (token !== emptyStartToken) return;
  ui['frame-connect-build'].href = '/p/' + encodeURIComponent(projectId) + '/settings#setting-build';
  showEmptyStart('화면 빌드가 연결되지 않았습니다.', { connect: candidates });
}

function startProjectPolicy(event) {
  const fromEmptyState = event.currentTarget === ui['frame-start-policy'];
  const errorElement = ui['frame-start-error'];
  errorElement.hidden = true;
  void perform('', async () => {
    try {
      const result = await request('/api/conversations', { start: 'project-policy' });
      state = result.state;
      location.assign(conversationLocation(state.conversations[result.conversationId]));
    } catch (error) {
      if (!fromEmptyState) throw error;
      errorElement.textContent = error.message;
      errorElement.hidden = false;
    }
  });
}
ui['frame-start-policy'].addEventListener('click', startProjectPolicy);
ui['frame-create-screen'].addEventListener('click', () => ui['new-canvas-screen'].click());

function openBoard(retry = false, requestedScreen) {
  clearTimeout(boardTimer);
  boardVisible = false;
  reviewLinkHandled = false;
  ui['frame-message'].textContent = '제품 화면을 불러오고 있습니다.';
  ui['frame-retry'].hidden = true;
  resetEmptyStart();
  ui['frame-list'].hidden = true;
  ui['frame-empty'].hidden = false;
  const url = new URL(projectUrl('/canvas-board'), location.origin);
  url.searchParams.set('controls', 'host');
  let requested = requestedScreen ?? new URLSearchParams(location.search).get('screen');
  if (!requested && lastScreenKey) {
    try { requested = localStorage.getItem(lastScreenKey); } catch { /* open the first screen */ }
  }
  if (/^[a-z0-9-]{1,100}$/.test(requested ?? '')) url.searchParams.set('screen', requested);
  if (retry) url.searchParams.set('retry', Date.now());
  board.src = url.href;
  board.hidden = false;
  boardTimer = setTimeout(() => canvasLoadError('캔버스 화면이 아직 열리지 않았습니다.'), 12000);
}

async function start(retry = false, requestedScreen) {
  if (boardReopening) return;
  boardReopening = true;
  try {
    const view = conversationLibrary ? '?view=conversations' : pmMode ? '?review=pm' : '';
    const snapshot = await request('/api/workspace' + view);
    ({ state, project, requestKey, frameEditor } = snapshot);
    activeProjectId = snapshot.activeProject;
    proposals = snapshot.proposals ?? [];
    reviewPrototypes = Array.isArray(snapshot.reviewPrototypes) ? snapshot.reviewPrototypes : [];
    frameEditors = snapshot.frameEditors ?? (frameEditor ? [frameEditor] : []);
    areaInspectionFrame = snapshot.areaInspectionFrame;
    screenAuthoring = snapshot.screenAuthoring;
    projectPolicyContext = snapshot.projectPolicyContext;
    renderCreationControls();
    projectDesign = snapshot.design;
    handoffFrameId = snapshot.handoffEnabled ? project?.offlineHandoff?.frameId : undefined;
    pmReview = snapshot.pmReview;
    if (pmReview) {
      setInlinePolicy('pm-source', pmReview.source);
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
        lastConversationKey = 'policy-canvas.conversation.' + active.id;
        select.replaceChildren(...snapshot.projects.map(item => new Option(item.name, item.id)));
        select.value = active.id;
        ui['project-repository'].hidden = !active.repository;
        if (active.repository) ui['project-repository'].href = 'https://github.com/' + active.repository;
        else ui['project-repository'].removeAttribute('href');
        ui['project-settings'].href = '/p/' + active.id + '/settings';
        ui['project-repository'].title = active.repository;
        ui['project-repository'].setAttribute('aria-label', active.name + ' 개발 요청 대상 저장소');
        ui['project-settings'].hidden = false;
        ui['project-subtitle'].hidden = true;
        ui['project-switcher'].hidden = false;
      }
    }
    for (const policy of snapshot.policies ?? []) policies.set(policy.id, policy);
    ui['project-subtitle'].textContent = project?.inventory ?
      project.name + ' · 화면 ' + project.inventory.total + '개' : project?.name || '프로젝트 연결 대기';
    if (conversationLibrary) {
      conversationResumeFrames = snapshot.conversationResumeFrames ?? {};
      frames.clear();
      for (const frame of snapshot.conversationFrames ?? []) frames.set(frame.id, frame);
      libraryLoaded = true;
      ui['conversation-library-project'].textContent = snapshot.projects?.find(item => item.id === snapshot.activeProject)?.name ?? project?.name ?? '';
      const params = new URLSearchParams(location.search);
      const preferredScreen = requestedScreen ?? params.get('screen');
      if (workspace.hasAttribute('data-library-detail')) {
        renderConversationLibraryDetail();
        renderWork();
      } else {
        if (frames.has(preferredScreen)) selected = preferredScreen;
        const id = params.get('conversation');
        if (id && !activateConversation(id)) notice('이 프로젝트에서 해당 대화를 찾지 못했습니다.', true);
      }
      renderConversationLibrary();
    } else if (project?.canvas) openBoard(retry, requestedScreen);
    else if (snapshot.buildState === 'absent') await showMissingBuild(snapshot.activeProject);
    else canvasLoadError('연결된 화면 빌드를 열지 못했습니다. 프로젝트 설정에서 화면 빌드를 확인해 주세요.');
  } catch (error) {
    if (conversationLibrary) {
      ui['conversation-library-status'].textContent = error.message;
      ui['conversation-library-retry'].hidden = false;
    } else canvasLoadError(error.message);
  } finally {
    boardReopening = false;
  }
  if (!retry) await loadModels().catch(error => notice(error.message, true));
}
ui['frame-list'].href = projectUrl('/screens');
ui['screen-creation-settings'].href = projectUrl('/settings');
ui['canvas-create-actions'].hidden = conversationLibrary;
document.getElementById('project-tools').href = projectUrl('/tools');
document.querySelector('.identity').href = projectUrl('/');
ui['project-work-link'].href = projectUrl('/work');
ui['development-work-link'].href = projectUrl('/work#requests');
ui['conversation-library-full'].href = projectUrl('/conversations');
if (conversationLibrary) {
  document.title = 'AI 대화 목록 · 정책 캔버스';
  ui['conversation-library-canvas'].hidden = false;
  ui['conversation-library-canvas'].href = projectUrl('/');
  ui['conversation-library'].hidden = false;
  ui['conversation-library-empty'].hidden = false;
  ui['conversation-library-detail'].hidden = false;
  ui.inspector.setAttribute('aria-labelledby', 'conversation-library-detail-title');
  workspace.append(ui.notice);
  window.addEventListener('pageshow', event => { if (event.persisted) void start(true); });
}
ui['project-select'].addEventListener('change', event => {
  if (/^[a-z0-9-]{1,64}$/.test(event.target.value)) location.assign('/p/' + event.target.value + (conversationLibrary ? '/conversations' : '/'));
});
for (const panel of document.querySelectorAll('.top-menu-panel[popover]')) {
  const trigger = document.querySelector('[popovertarget="' + panel.id + '"]');
  panel.addEventListener('toggle', event => {
    if (event.newState !== 'open') return;
    const gap = 8, edge = 8, box = trigger.getBoundingClientRect();
    const width = Math.min(panel.offsetWidth, innerWidth - edge * 2);
    const below = innerHeight - box.bottom - gap - edge;
    const above = box.top - gap - edge;
    const openAbove = below < Math.min(panel.scrollHeight, 220) && above > below;
    panel.style.maxHeight = Math.max(0, openAbove ? above : below) + 'px';
    panel.style.top = Math.round(openAbove ? box.top - gap - panel.offsetHeight : box.bottom + gap) + 'px';
    const start = panel.id === 'fit-menu' ? box.left : box.right - width;
    panel.style.left = Math.round(Math.max(edge, Math.min(start, innerWidth - width - edge))) + 'px';
    [...panel.querySelectorAll('a[href], button')].find(item => !item.disabled && item.checkVisibility())?.focus({ preventScroll: true });
  });
  panel.addEventListener('click', event => {
    const item = event.target.closest('a[href], button');
    if (!item || item.disabled) return;
    panel.hidePopover();
    if (item.matches('button')) trigger.focus({ preventScroll: true });
  }, true);
  panel.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const items = [...panel.querySelectorAll('a[href], button')].filter(item => !item.disabled && item.checkVisibility());
    const edgeItem = event.shiftKey ? items[0] : items.at(-1);
    if (document.activeElement === edgeItem) { event.preventDefault(); panel.hidePopover(); trigger.focus(); }
  });
}
function closeTopMenus() {
  document.querySelectorAll('.top-menu-panel:popover-open').forEach(panel => panel.hidePopover());
}
addEventListener('resize', closeTopMenus);
addEventListener('blur', () => {
  requestAnimationFrame(() => { if (document.activeElement === board) closeTopMenus(); });
});
ui['frame-retry'].addEventListener('click', () => start(true));
void start();
