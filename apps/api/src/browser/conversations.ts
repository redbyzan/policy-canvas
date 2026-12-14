import type { Conversation, PrototypeVerification, Workspace } from '../workspace.js';

type CanvasConversation = Conversation & {
  prototypeDetails?: { id: string; artifact: string; draftDigest: string };
};

export function conversationEntries(state: Workspace, frames: ReadonlyMap<string, { title: string }>): CanvasConversation[] {
  const legacy = Object.entries(state.screens)
    .filter(([, item]) => item.history.length || item.screenProposal || item.screenReceipt)
    .map(([frameId, item]) => ({ ...item, id: 'screen:' + frameId, frameId,
      frameTitle: frames.get(frameId)?.title ?? state.deletedScreens?.[frameId]?.title ?? frameId,
      updatedAt: item.history.at(-1)?.createdAt ?? '' }));
  return [...Object.values(state.conversations ?? {}), ...legacy]
    .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
}

export function conversationTitle(entry: CanvasConversation) {
  const first = entry.history.find(item => item.role === 'user');
  return (entry.workflowPolicy?.title || first?.text || first?.attachments?.[0]?.name ||
    (entry.canvasFileId && entry.frameTitle) || '새 대화').replace(/\s+/g, ' ').trim().slice(0, 64) || '새 대화';
}

export function conversationProgress(entry: CanvasConversation) {
  if (entry.prototypeReceipt || entry.prototypeVerification || entry.prototypeVerifications?.length) return workflowPrototypeStatus(entry);
  if (entry.prototypeProposal) return '실행 프로토타입 등록 전';
  if (entry.screenReceipt) return '화면 등록';
  if (entry.screenProposal) return '화면 시안';
  if (entry.workflowPolicy) return '정책 초안';
  return '';
}

export function workflowVerification(entry?: CanvasConversation) {
  const report = entry?.prototypeVerification;
  const details = entry?.prototypeDetails;
  return entry?.prototypeCurrent !== false && report && details &&
    report.prototypeId === details.id && report.prototypeId === entry?.prototypeReceipt?.id &&
    report.version?.artifact === details.artifact && report.version?.draftDigest === details.draftDigest ? report : undefined;
}

export function prototypeObservationStatus(report?: PrototypeVerification) {
  return report?.passed ? '프로토타입 관찰 통과' : report ? '프로토타입 관찰 미통과' : '프로토타입 미검수';
}

export function workflowPrototypeStatus(entry?: CanvasConversation) {
  const report = workflowVerification(entry);
  if (report) return prototypeObservationStatus(report);
  if (entry?.prototypeVerifications?.length || entry?.prototypeVerification) return '프로토타입 재검수 필요';
  return entry?.prototypeReceipt ? prototypeObservationStatus() : entry?.prototypeProposal ? '등록 전' : '제작 전';
}

export function conversationLocation(entry: { id: string; frameId: string }, options: {
  path?: string; projectPolicyId?: string; resumeFrames?: Record<string, string | undefined>; projectUrl: (path: string) => string;
}) {
  const params = new URLSearchParams({ conversation: entry.id, panel: 'ai' });
  if (entry.frameId !== options.projectPolicyId) params.set('screen', options.resumeFrames?.[entry.id] ?? entry.frameId);
  return options.projectUrl((options.path ?? '/conversations') + '?' + params);
}

export function conversationHistoryUrl(href: string, id: string, frameId: string, projectPolicyId?: string) {
  const url = new URL(href);
  url.searchParams.set('conversation', id);
  if (frameId === projectPolicyId) url.searchParams.delete('screen');
  else url.searchParams.set('screen', frameId);
  url.searchParams.set('panel', 'ai');
  url.searchParams.delete('draft');
  url.searchParams.delete('policy-request');
  return url;
}

const conversationTimeFormat = new Intl.DateTimeFormat('ko-KR', {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
});

function conversationRowHeading(entry: CanvasConversation, dateTitle: Intl.DateTimeFormat) {
  const heading = document.createElement('span');
  heading.className = 'conversation-row-heading';
  const title = document.createElement('strong');
  title.textContent = conversationTitle(entry);
  title.title = title.textContent;
  heading.append(title);
  const date = new Date(entry.updatedAt);
  if (Number.isFinite(date.getTime())) {
    const time = document.createElement('time');
    time.dateTime = date.toISOString();
    time.textContent = conversationTimeFormat.format(date);
    time.title = dateTitle.format(date);
    heading.append(time);
  }
  return heading;
}

type ConversationListOptions = {
  active?: string;
  busy: boolean;
  dateTitle: Intl.DateTimeFormat;
  selectConversation: (id: string) => void;
};

export function renderConversationPopover(elements: { empty: HTMLElement; items: HTMLElement },
  entries: CanvasConversation[], options: ConversationListOptions) {
  elements.empty.hidden = entries.length > 0;
  elements.items.replaceChildren(...entries.map(entry => {
    const button = document.createElement('button');
    button.type = 'button';
    button.disabled = options.busy;
    button.dataset.conversationId = entry.id;
    button.setAttribute('aria-current', String(entry.id === options.active));
    button.append(conversationRowHeading(entry, options.dateTitle));
    button.addEventListener('click', () => options.selectConversation(entry.id));
    return button;
  }));
}

interface ConversationLibraryElements {
  items: HTMLElement;
  filter: HTMLInputElement;
  status: HTMLElement;
  create: HTMLButtonElement;
  retry: HTMLElement;
  emptyTitle: HTMLElement;
  emptyCopy: HTMLElement;
}

export function renderConversationLibraryList(elements: ConversationLibraryElements, entries: CanvasConversation[],
  options: ConversationListOptions & {
    frames: ReadonlyMap<string, { title: string }>;
    locationFor: (entry: CanvasConversation) => string;
  }) {
  const { items, filter, status, create, retry, emptyTitle, emptyCopy } = elements;
  const query = filter.value.trim().toLocaleLowerCase('ko');
  const focused = document.activeElement;
  const focusId = focused instanceof HTMLElement && items.contains(focused) ? focused.dataset.conversationId : undefined;
  const visible = entries.filter(entry => !query || [
    conversationTitle(entry), options.frames.get(entry.frameId)?.title ?? entry.frameTitle,
    conversationProgress(entry), ...entry.history.map(message => message.text),
  ].some(text => text?.toLocaleLowerCase('ko').includes(query)));
  const statusText = visible.length ? '대화 ' + visible.length.toLocaleString('ko-KR') + '개' :
    query ? '검색 조건에 맞는 대화가 없습니다.' : '이 프로젝트에 저장된 대화가 없습니다.';
  if (status.textContent !== statusText) status.textContent = statusText;
  filter.disabled = !entries.length;
  create.disabled = options.busy || !options.frames.size;
  retry.hidden = true;
  items.replaceChildren(...visible.map(entry => {
    const row = document.createElement('li');
    const link = document.createElement('a');
    link.href = options.locationFor(entry);
    link.dataset.conversationId = entry.id;
    if (entry.id === options.active) link.setAttribute('aria-current', 'page');
    link.append(conversationRowHeading(entry, options.dateTitle));
    link.addEventListener('click', event => {
      if (event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      options.selectConversation(entry.id);
    });
    row.append(link);
    return row;
  }));
  if (focusId) Array.from(items.querySelectorAll('a')).find(link => link.dataset.conversationId === focusId)?.focus({ preventScroll: true });
  emptyTitle.textContent = entries.length ? '대화를 선택하세요' : '첫 대화를 시작하세요';
  emptyCopy.textContent = entries.length ? '진행 중인 정책, 화면, 프로토타입을 이어서 확인할 수 있습니다.' :
    '작업 기준 화면을 고르면 같은 프로젝트에서 대화를 시작합니다.';
}
