import type { ScreenshotPreview, WebEvidence as WebText } from '../../../lib/policy-context.mjs';
import type { ImplementationEvidence } from '../../../lib/policy-implementation.mjs';

// Strict Canvas board contracts. Only messages with a narrow typed contract live here;
// every other board message keeps flowing through the generic transport path.

export interface BoardBatchSelection {
  /** Unique frame ids currently selected. An empty array is a valid cleared selection. */
  ids: string[];
  /** True while the marquee selection mode is on. */
  mode: boolean;
}

export type BoardBatchParse =
  | { kind: 'selection'; selection: BoardBatchSelection }
  | { kind: 'invalid' };

export function parseBoardBatch(value: unknown): BoardBatchParse {
  if (value === null || typeof value !== 'object') return { kind: 'invalid' };
  const { ids, mode } = value as Record<string, unknown>;
  if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string')) return { kind: 'invalid' };
  return { kind: 'selection', selection: { ids: [...new Set(ids as string[])], mode: mode === true } };
}

export type BoardBatchCommand =
  | { type: 'workspace:batch-mode'; enabled: boolean }
  | { type: 'workspace:batch-clear' };

export function boardBatchCommandDetail(command: BoardBatchCommand): [type: string, detail: Record<string, unknown>] {
  const { type, ...detail } = command;
  return [type, detail];
}

export type AttachmentEntry = {
  name: string;
  kind: 'image' | 'document';
  preview?: string;
  file?: File;
  previewId?: string;
};

export type AttachmentPreview =
  | { kind: 'image'; blob: Blob }
  | { kind: 'image'; data: string; mediaType: string }
  | { kind: 'document'; text: string; truncated: boolean };

export type AttachmentDraftsView = {
  key: string;
  files: readonly AttachmentEntry[];
  busy: boolean;
};

export type AttachmentViewHost = {
  pickerSlot: HTMLElement;
  list: HTMLElement;
  notice: HTMLElement;
  dialog: HTMLDialogElement;
  accept: string;
  onPick: (files: File[]) => void;
  onRemove: (key: string, entry: AttachmentEntry) => void;
  onPreview: (entry: AttachmentEntry, trigger: HTMLButtonElement) => void;
  fallbackFocus: () => HTMLElement;
};

export type AttachmentViews = {
  setPicker: (state: Partial<{ hidden: boolean; disabled: boolean }>) => void;
  focusPicker: () => void;
  setDrafts: (state: Partial<AttachmentDraftsView>) => void;
  setNotice: (text: string) => void;
  openPreview: (name: string, kind: AttachmentEntry['kind'], trigger: HTMLElement,
    load: (signal: AbortSignal) => Promise<AttachmentPreview>) => Promise<void>;
};

export type ScreenSummary = {
  notes: string;
  size: string;
  version: string;
  designSystem: string;
  sources: readonly string[];
  designScreens: readonly { id: string; title: string }[];
};
export type PolicySummary = {
  status: string;
  available: boolean;
  summary: string;
  action: string;
};
export type SpecificationRow = readonly [label: string, value: string];

/** The setters the browser shell uses to feed the React workspace summary. */
export type WorkspaceSummaryFeed = {
  setScreen: (screen: ScreenSummary) => void;
  setPolicy: (policy: PolicySummary) => void;
  setSpecifications: (rows: readonly SpecificationRow[]) => void;
};

export type WorkspaceShellControls = {
  overviewHidden: boolean;
  screenEdit: { hidden: boolean; disabled: boolean; pressed: boolean; label: string };
  resumeEdit: { hidden: boolean; disabled: boolean; title: string };
  reviewImport: { hidden: boolean; disabled: boolean };
  noLinkedPolicyHidden: boolean;
  draft: { title: string; status: string; approved: boolean; readHidden: boolean; disabled: boolean; note: string };
  staleReview: { hidden: boolean; current?: { href: string; label: string } };
  records: { hidden: boolean; previousHidden: boolean; historyHidden: boolean; historyHref: string };
  policyActions: { editHidden: boolean; writeDisabled: boolean; sendHidden: boolean; sendDisabled: boolean };
};

export const workspacePanelTabs = ['screen', 'policy', 'prototype', 'ai'] as const;
export type WorkspacePanelTab = typeof workspacePanelTabs[number];
export type WorkspaceShellNavigation = {
  compact: boolean;
  tab: WorkspacePanelTab;
  propertiesOpen: boolean;
  policyWork: boolean;
  conversation: boolean;
  title: string;
  screenType: string;
  screenTypeHidden: boolean;
  returnChatHidden: boolean;
};

export type WorkspaceShellSlots = {
  toolbar: HTMLElement;
  libraryNew: HTMLElement;
  returnChat: HTMLElement;
  heading: HTMLElement;
  staleReview: HTMLElement;
  noLinkedPolicy: HTMLElement;
  draftHeading: HTMLElement;
  readDraft: HTMLElement;
  draftNote: HTMLElement;
  records: HTMLElement;
  policyActions: HTMLElement;
};
export type WorkspaceShellHost = {
  documentBody: HTMLElement;
  workspace: HTMLElement;
  inspector: HTMLElement;
  overview: HTMLElement;
  draftCard: HTMLElement;
  panels: Record<WorkspacePanelTab, HTMLElement>;
};
export type WorkspaceDraftPresentation = { cardHidden: boolean; documentHidden: boolean };
export type WorkspaceShellView = {
  setControls: (controls: WorkspaceShellControls) => void;
  setNavigation: (navigation: Partial<WorkspaceShellNavigation>) => void;
  setLibraryNewDisabled: (disabled: boolean) => void;
  setDraftPresentation: (presentation: WorkspaceDraftPresentation) => void;
};

export type ProductTestReport = {
  title: string;
  evidence: ImplementationEvidence[];
  scenarios?: string[];
  needsReconnection?: boolean;
  needsCompletion?: boolean;
};

export type ProductTestViewHost = {
  status: HTMLElement;
  runStatus: HTMLElement;
  evidence: HTMLElement;
  formatTime: (value: string | undefined) => string;
  onRun: (policyIndex: number, scenario: string) => void;
};

export type ProductTestViews = {
  setStatus: (value: string) => void;
  setRunStatus: (value: string, error?: boolean) => void;
  clear: () => void;
  show: (reports: readonly ProductTestReport[], projectId: string) => void;
  setRunning: (running: boolean) => void;
  focusRun: (policyIndex: number, scenario: string, fallback: HTMLElement) => void;
};

export type ProductTestOverviewState = Partial<{ status: string; available: boolean }>;

export type ConversationListItem = {
  id: string;
  title: string;
  detail: string;
  active: boolean;
  disabled: boolean;
  onSelect: () => void;
};

/** The click facts the controller needs to honour modifier keys and button. */
export type ConversationOpenEvent = {
  button: number; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; preventDefault: () => void;
};

export type ConversationLibraryRow = {
  id: string;
  href: string;
  title: string;
  /** Present only when `updatedAt` parses; `label` is the tooltip. */
  time?: { iso: string; text: string; label: string };
  current: boolean;
  onOpen: (event: ConversationOpenEvent) => void;
};

export type WebEvidenceData = {
  identity: string;
  title: string;
  web?: Pick<WebText, 'status' | 'excerpt' | 'truncation'> & { observedTime: string };
  preview?: Pick<ScreenshotPreview, 'url' | 'viewport' | 'status' | 'reason'> & { capturedTime: string };
  loadScreenshot: (signal: AbortSignal) => Promise<Blob>;
};

export type TranscriptSource = { text: string; web?: WebEvidenceData };

export type TranscriptMessage = {
  role: string;
  /** Stable within a conversation: history index, or 'feedback' / 'pending'. */
  key: string;
  pending: boolean;
  feedback?: string;
  text?: string;
  attachments?: readonly AttachmentEntry[];
  sources?: readonly TranscriptSource[];
  time?: { iso: string; text: string };
  copyable: boolean;
  scope?: { count: number; allowAll: boolean; disabled: boolean;
    choose: (choice: 'single' | 'all' | 'cancel') => void };
  onOpenPolicy?: () => void;
  onDraft?: () => void;
};

export type TranscriptCopy = {
  copy: (text: string, trigger: HTMLButtonElement) => Promise<void>;
  setStatus: (text: string) => void;
  fail: (message: string) => void;
};

export type TranscriptView = {
  /** Identity scope: changing it remounts every message. */
  conversationKey: string;
  messages: readonly TranscriptMessage[];
  intro?: string;
  copy: TranscriptCopy;
  openAttachment: (entry: AttachmentEntry, trigger: HTMLButtonElement) => void;
};

export type ConversationViewSlots = { list?: HTMLElement; library?: HTMLElement; transcript?: HTMLElement };

export type ConversationViews = {
  renderList: (items: readonly ConversationListItem[]) => void;
  renderLibrary: (rows: readonly ConversationLibraryRow[]) => void;
  renderTranscript: (view: TranscriptView) => void;
};
