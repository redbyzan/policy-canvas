import type { PolicyDocument } from './policy-document.mjs';
import type { PolicyStory } from './policy-story.mjs';

export type BatchFrame = { id: string; title: string };
export type BatchFrameCatalog = { readonly size: number; get(id: string): BatchFrame | undefined };
export type BatchPost = (type: string, detail?: Record<string, unknown>) => void;
export type BatchKind = 'request' | 'policy';
export type BatchElementName = 'toggle' | 'createRequest' | 'writePolicy' | 'reviewPolicies';
export type BatchElements = Partial<Record<BatchElementName, HTMLButtonElement | null>>;
export type BatchActions = {
  reviewRequests(frames: readonly BatchFrame[], trigger: HTMLButtonElement): void;
  createRequest(): void;
  writePolicy(): void;
  reviewPolicies(): void;
  focusBoard(): void;
};
export type BatchSelectionMount = {
  boardMessages: { 'board:batch': (message: { type: string; [key: string]: unknown }) => void };
  refresh: () => void;
  frames: () => readonly BatchFrame[];
  mode: () => boolean;
  active: () => boolean;
  stopSelectionMode: () => void;
  clear: () => void;
  elements: BatchElements;
};
export type BatchSelectionOptions = {
  toggleSlot: HTMLElement; toolbarSlot: HTMLElement; post: BatchPost; catalog: BatchFrameCatalog; actions: BatchActions;
};
export declare function mountBatchSelection(options: BatchSelectionOptions): BatchSelectionMount;

export type WorkbenchStage = 'story' | 'policy' | 'request';
export type WorkbenchPolicy = {
  title: string; source: string; digest: string; story?: PolicyStory | null; approvedAt?: string | null;
  journey?: string[];
  tasks: { frameId: string; contribution?: string; instruction: string }[];
};
export type WorkbenchProposal = { story: PolicyStory; journey: string[]; digest: string };
export type WorkbenchDiscussion = {
  history: { role: string; text: string }[];
  proposal?: WorkbenchProposal | null;
};
export type WorkbenchReceipt = { id: string };
export type WorkbenchPreview = {
  brief: { title: string; repository?: string; digest: string; batch?: { tasks: { frameId: string; instruction: string }[] } };
  version: string;
  request?: WorkbenchReceipt | null;
};
export type WorkbenchScenarios = { text: string } | { document: PolicyDocument; source: string };
export type WorkbenchView = {
  project: string; screens: string[]; scopeOpen: boolean; journeyOpen: boolean; sourceOpen: boolean;
  stage: WorkbenchStage; busy: boolean; requirement: string; policy?: WorkbenchPolicy | null; stale: boolean;
  discussion?: WorkbenchDiscussion | null; preview?: Pick<WorkbenchPreview, 'brief'>; receiptHref?: string;
  titles: Record<string, string>; status: string; statusError: boolean; guidance: string;
  models: readonly { id: string; label: string }[];
  model: string; modelStatus: string; modelsRefreshing: boolean;
  scenarios?: WorkbenchScenarios;
};
export type WorkbenchActions = {
  close(): void; stage(stage: WorkbenchStage): void; submit(): void; refine(): void; draft(): void;
  chooseModel(id: string): void; refreshModels(): void;
  policy(): void; approve(): void; request(): void; send(): void; copy(button: HTMLButtonElement): void;
};
export type WorkbenchMount = {
  get: () => WorkbenchView;
  set: (patch: Partial<WorkbenchView>) => void;
  focus: (id: string) => void;
  scrollMain: (top?: number) => void;
  scrollHistoryToEnd: () => void;
};
export declare function mountBatchWorkView(dialog: HTMLDialogElement, actions: WorkbenchActions): WorkbenchMount;
export type WorkbenchApprovalInput = { policy?: WorkbenchPolicy | null; stale?: boolean };
export declare function isWorkbenchApproved(view: WorkbenchApprovalInput): boolean;
export declare function workbenchPolicyStatus(view: WorkbenchApprovalInput): string;
