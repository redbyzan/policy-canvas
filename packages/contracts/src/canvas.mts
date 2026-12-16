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
