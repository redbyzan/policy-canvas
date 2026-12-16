import type { ChangeScopeData, PolicyHref } from './canvas-screen-creation.mjs';

/** The subset of a React click event the request dialog's policy link handler reads. */
export type PolicyLinkEvent = {
  metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; preventDefault: () => void;
};

export type DevelopmentChannel = 'inbox' | 'file' | 'github';
export type DevelopmentRequestView = {
  channel: DevelopmentChannel;
  status: string;
  error: boolean;
  sending: boolean;
  project: string;
  repository: string;
  screen: string;
  build: string;
  digest: string;
  verification: string;
  requirements: string;
  policy?: { title: string; source: string };
  policyLink?: { label: string; href: string };
  canSend: boolean;
  canGitHub: boolean;
  githubDisabled: boolean;
  canDownload: boolean;
  receipt?: { id: string; href: string; note: string };
};
export type DevelopmentRequestActions = {
  close: () => void;
  select: (channel: DevelopmentChannel) => void;
  policy: (event: PolicyLinkEvent) => void;
  send: () => void;
  copy: (button: HTMLButtonElement) => void;
  download: () => void;
  github: () => void;
};
export declare function mountDevelopmentRequestView(dialog: HTMLDialogElement, actions: DevelopmentRequestActions): {
  set: (patch: Partial<DevelopmentRequestView>) => void;
  focusReceipt: () => void;
};

export type DevelopmentDecision = 'approved' | 'declined';
export type DevelopmentApprovalView = {
  inbox: string;
  status: string;
  title: string;
  target: string;
  scope?: string;
  awaiting: boolean;
  busy: boolean;
};
export declare function mountDevelopmentApprovalView(dialog: HTMLDialogElement, decide: (decision: DevelopmentDecision) => void): {
  set: (patch: Partial<DevelopmentApprovalView>) => void;
  focusInbox: () => void;
};

type HandoffStatus = { status: string; error: boolean };
export type HandoffPreviewView = {
  repository: string; screen: string; build: string; design: string; review: string; title: string; files: readonly string[];
};
export type HandoffLink = { label: string; href?: string };
export type HandoffResultView = { number: string | number; commit?: string; links: readonly HandoffLink[]; tracking: string };
export type GitHubHandoffView = HandoffStatus & {
  preview?: HandoffPreviewView; result?: HandoffResultView; retry: boolean; sending: boolean;
};
export declare function mountGitHubHandoffView(dialog: HTMLDialogElement, actions: {
  close: () => void;
  retry: () => void;
  confirm: () => void;
}): { set: (patch: Partial<GitHubHandoffView>) => void };

export type HandoffReviewView = HandoffStatus & { source: string; observed: string; sending: boolean; ready: boolean };
export declare function mountHandoffReviewView(dialog: HTMLDialogElement, actions: {
  close: () => void;
  change: (text: string) => void;
  finish: () => void;
}): { set: (patch: Partial<HandoffReviewView>) => void };

export type InboxEvidenceFile = { id: string; name: string; mime: string };
export type InboxRequestDetail = {
  id: string;
  label: string;
  instruction: string;
  source: string;
  showSource: boolean;
  files: readonly InboxEvidenceFile[];
};
export type DevelopmentInboxView = {
  requests: readonly { id: string; title: string }[];
  selected: string;
  status: string;
  detail?: InboxRequestDetail;
  feedback: string;
  attaching: boolean;
};
export type DevelopmentInboxActions = {
  select: (id: string) => void;
  fileUrl: (requestId: string, fileId: string) => string;
  attach: (input: { path: string; file?: File }, form: HTMLFormElement) => void;
};
export declare function mountDevelopmentInboxView(dialog: HTMLDialogElement, actions: DevelopmentInboxActions): {
  set: (patch: Partial<DevelopmentInboxView>) => void;
  get: () => DevelopmentInboxView;
};

export type OutboxCompletion = { commit: string; files: readonly string[] };
export type OutboxRow = {
  id: string;
  title: string;
  meta: string;
  status: string;
  completion?: OutboxCompletion;
  change?: {
    description: string;
    instruction?: string;
    scope: ChangeScopeData;
    policyHref: PolicyHref;
    send?: { label: string; run: () => Promise<string> };
    copy?: (trigger: HTMLButtonElement) => Promise<void>;
  };
  review?: { label: string; run: () => Promise<void> };
  inboxUrl?: string;
};
export type DevelopmentOutboxView = {
  title: string;
  status: string;
  rows: readonly OutboxRow[];
  batch: boolean;
};
export type OutboxBatchAction = 'policy' | 'request';
export declare function mountDevelopmentOutboxView(dialog: HTMLDialogElement, onBatch: (action: OutboxBatchAction) => void): {
  set: (patch: Partial<DevelopmentOutboxView>) => void;
  isReading: () => boolean;
  updateRows: (items: ReadonlyMap<string, Pick<OutboxRow, 'status' | 'completion'>>) => void;
};
