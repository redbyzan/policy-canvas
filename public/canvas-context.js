import { createBoardTransport } from './canvas-board-transport.js';
import { createCanvasHistory, readCanvasRoute } from './canvas-routes.js';
import { createWorkspaceClient } from './canvas-workspace.js';
import { navigationState, workspaceState } from './canvas-state.js';

const ui = Object.fromEntries([...document.querySelectorAll('[id]')].map(element => [element.id, element]));
const board = ui['board-frame'];
const areaComposer = ui['canvas-selection'];
const areaMessage = ui['canvas-message'];
const workspace = document.querySelector('.workspace');
const {
  projectPath, projectUrl, conversationLibrary, pmMode,
  openDialogueOnLoad, reviewLinkScreen, reviewLinkDigest,
} = readCanvasRoute(location);
const canvasHistory = createCanvasHistory({ location, history });
const pageParams = canvasHistory.search();
const reviewTimeFormat = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' });
let noticeTimer;
const boardTransport = createBoardTransport({
  board, location, projectUrl,
  readStoredScreen: () => {
    if (!navigationState.lastScreenKey) return null;
    try { return localStorage.getItem(navigationState.lastScreenKey); }
    catch { return null; }
  },
});
const boardAction = boardTransport.post;

function notice(text, error = false, linger = false) {
  clearTimeout(noticeTimer);
  ui.notice.textContent = text;
  ui.notice.classList.toggle('error', error);
  ui.notice.hidden = !text;
  if (text && !linger) noticeTimer = setTimeout(() => { ui.notice.hidden = true; }, 4500);
}

const workspaceClient = createWorkspaceClient({
  projectUrl,
  getState: () => workspaceState.state,
  getRequestKey: () => workspaceState.requestKey,
  setRequestKey: key => { workspaceState.requestKey = key; },
  getSelected: () => navigationState.selected,
});
const { request, refreshWorkspaceSession } = workspaceClient;

function conversationActive() { return navigationState.tab === 'ai'; }

function dialogueTarget() { return navigationState.target ?? navigationState.selected; }

function policyTarget() { return navigationState.tab === 'ai' ? navigationState.target ?? navigationState.selected : navigationState.selected; }

function work(id = policyTarget()) { return workspaceState.state.screens[id] ?? { history: [] }; }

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

function formatReviewTime(value) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? reviewTimeFormat.format(date) : String(value ?? '');
}

export {
  areaComposer,
  areaMessage,
  board,
  boardAction,
  canvasHistory,
  boardTransport,
  conversationActive,
  conversationLibrary,
  copyText,
  dialogueTarget,
  formatReviewTime,
  notice,
  openDialogueOnLoad,
  pageParams,
  pmMode,
  policyTarget,
  projectPath,
  projectUrl,
  refreshWorkspaceSession,
  request,
  reviewLinkDigest,
  reviewLinkScreen,
  reviewTimeFormat,
  ui,
  work,
  workspace,
  workspaceClient,
};
