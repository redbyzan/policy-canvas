import { createBoardTransport } from './canvas-board-transport.js';
import { createCanvasHistory, readCanvasRoute } from './canvas-routes.js';
import { createWorkspaceClient } from './canvas-workspace.js';
import { navigationState, workspaceState } from './canvas-state.js';
import type { ScreenWork } from '../workspace.js';

/** Elements are looked up by id at startup; controllers narrow them where they need a specific tag. */
type UiElement = HTMLElement & Partial<Pick<HTMLInputElement, 'value' | 'checked' | 'disabled' | 'placeholder' | 'files' | 'select'>>;
type UiMap = Record<string, UiElement> & { notice: HTMLElement; 'board-frame': HTMLIFrameElement };

export const ui = Object.fromEntries(
  [...document.querySelectorAll<HTMLElement>('[id]')].map(element => [element.id, element]),
) as UiMap;
const board = ui['board-frame'];
const workspace = document.querySelector<HTMLElement>('.workspace');
const {
  projectPath, projectUrl, conversationLibrary, pmMode,
  openDialogueOnLoad, reviewLinkScreen, reviewLinkDigest,
} = readCanvasRoute(location);
const canvasHistory = createCanvasHistory({ location, history });
const pageParams = canvasHistory.search();
const reviewTimeFormat = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' });
let noticeTimer: ReturnType<typeof setTimeout> | undefined;
const boardTransport = createBoardTransport({
  board, location, projectUrl,
  readStoredScreen: () => {
    if (!navigationState.lastScreenKey) return null;
    try { return localStorage.getItem(navigationState.lastScreenKey); }
    catch { return null; }
  },
});
const boardAction = boardTransport.post;

function notice(text: string, error = false, linger = false) {
  clearTimeout(noticeTimer);
  ui.notice.textContent = text;
  ui.notice.classList.toggle('error', error);
  ui.notice.hidden = !text;
  if (text && !linger) noticeTimer = setTimeout(() => { ui.notice.hidden = true; }, 4500);
}

const workspaceClient = createWorkspaceClient({
  projectUrl,
  getState: () => workspaceState.state,
  getRequestKey: () => String(workspaceState.requestKey),
  setRequestKey: key => { workspaceState.requestKey = key; },
  getSelected: () => navigationState.selected,
});
const { request, refreshWorkspaceSession } = workspaceClient;

function conversationActive() { return navigationState.tab === 'ai'; }

function dialogueTarget() { return navigationState.target ?? navigationState.selected; }

function policyTarget() { return navigationState.tab === 'ai' ? navigationState.target ?? navigationState.selected : navigationState.selected; }

export function work(id: string | undefined = policyTarget()): ScreenWork {
  return (id === undefined ? undefined : workspaceState.state.screens[id]) ?? { history: [] };
}

async function copyText(value: string, trigger: HTMLElement) {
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

function formatReviewTime(value: unknown) {
  const date = new Date(value as string | number);
  return Number.isFinite(date.getTime()) ? reviewTimeFormat.format(date) : String(value ?? '');
}

export {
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
  workspace,
  workspaceClient,
};
