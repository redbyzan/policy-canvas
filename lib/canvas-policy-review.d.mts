import type { PolicyDocument, PolicyMarkdown } from './policy-document.mjs';
import type { PolicyStory } from './policy-story.mjs';

export type ParsedPolicy = PolicyDocument | PolicyMarkdown | null;
export type ReviewApproval = { frameId: string; digest: string; source: string; inspection: string };

export type PolicyReaderHost = {
  /** Static <dialog id="gherkin-document"> with its children already cleared. */
  dialog: HTMLDialogElement;
  /** Focus fallback after the dialog closes (the policy tab). */
  policyTab: HTMLElement;
  /** Focus target after a successful approval (the approved-policy title). */
  approvedTitle: HTMLElement;
  /** Collapsed inline viewers: parsed lazily when their <details> opens. */
  collapsibleSources: HTMLElement[];
  parsePolicy: (source: string) => Promise<{ document: ParsedPolicy }>;
  copyText: (value: string, trigger: HTMLElement) => Promise<void>;
  perform: (text: string, action: () => Promise<void>) => Promise<void>;
  isBusy: () => boolean;
  frameTitle: (frameId: string) => string;
  inspectionFor: (frameId: string) => ReviewApproval | undefined;
  canApprove: (frameId: string) => boolean;
  approve: (approval: ReviewApproval) => Promise<void>;
};

export type PolicyInspection = ReviewApproval & { revision: number };
export type PolicyApprovalState = { hidden: boolean; disabled: boolean };
export type PolicyReaderView = {
  open: (title?: string, source?: string, opener?: HTMLElement, approval?: ReviewApproval) => void;
  setInline: (container: HTMLElement, source?: string) => void;
};
export type PolicyApprovalView = {
  set: (next: PolicyApprovalState) => void;
};

export declare function mountPolicyReader(host: PolicyReaderHost): PolicyReaderView;
export declare function mountPolicyApproval(options: { slot: HTMLElement; onApprove: () => void }): PolicyApprovalView;

export declare function renderPolicyDocument(container: HTMLElement, policy: ParsedPolicy, source: string, level?: number): void;
export declare function renderPolicyStory(container: HTMLElement, story?: PolicyStory | null): void;
