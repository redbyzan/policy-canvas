import type { PolicyInspection } from '../../../../lib/canvas-policy-review.mjs';
import type { PmMode, PmStep, PmVersion } from '../../../../lib/canvas-preview.mjs';
import type { Frame, Message, Policy, PolicySource, Project } from '../../../../lib/policy.mjs';
import type { ReviewPrototype } from '../../../../lib/review-prototype.mjs';
import type { DesignEditRule, ScreenEditValue } from '../../../../lib/composer-edit.mjs';
import type { AreaViewControl, ScreenSelection } from '../../../../lib/screen-selection.mjs';
import type { ScreenDesign } from '../../../../lib/screen-authoring.mjs';
import type { Proposal } from '../project.js';
import type { Workspace } from '../workspace.js';
import type { AttachmentEntry } from '@policy-canvas/contracts/canvas';

export const defaultMessageGuide = '이 화면에서 정할 동작을 설명해 주세요.';

/** Parsed JSON the server sends; the shape is owned by the individual controllers. */
type Payload = Record<string, unknown>;
type PendingPolicyRequest = Omit<NonNullable<Message['policyRequest']>, 'frameId'> & { frameId?: string };
export type DialogueFeedback = { message?: string; stopped?: boolean; unrestoredText?: string };
/** The in-flight dialogue request the composer owns; the transcript shows it as a pending message. */
export type DialogueIntent = 'chat' | 'design' | 'propose';
export type DialogueArea = ScreenSelection & { frameId: string; htmlContext?: Payload; view?: AreaViewControl[] };
export type DialoguePending = {
  id: string; key: string; frameId: string; conversationId?: string; intent: DialogueIntent; text: string;
  createdAt: string; attachments: AttachmentEntry[]; area?: DialogueArea;
  cancelling: boolean; cancelError?: string; requestStarted?: boolean; cancelledBeforeRequest?: boolean;
};
export type ScreenEditing = Payload & {
  editor: FrameEditor;
  selected?: string;
  areaMode?: 'ai' | 'manual';
  metrics?: Payload;
  original?: boolean;
  newPreview?: ScreenEditValue | null;
  selection?: DialogueArea;
};
export type CanvasPolicy = Omit<Policy, 'scenarios'> & { digest?: string; scenarios: { id: string; title: string; frameId?: string }[] };
export type CanvasFrame = Frame & { policies: CanvasPolicy[]; gap?: string; designRefs?: string[] };
export type FrameEditor = DesignEditRule & { artifact: string; designRevision: string; design: ScreenDesign };
export type PrototypeRun = { frame: string; token: string; frameId: string };
type PmReview = {
  frameId: string; commit: string; source: string; policyRevision: string; comparison?: string; reviewBridge: boolean;
};
type PmSession = { mode: PmMode; step: PmStep; version: PmVersion };

type CanvasWorkspace = Workspace & { workflowScreenArtifacts?: Record<string, string | undefined> };

export interface WorkspaceState {
  policies: Map<string, CanvasPolicy>;
  state: CanvasWorkspace;
  project: Project | undefined;
  activeProjectId: string | undefined;
  proposals: Proposal[];
  reviewPrototypes: ReviewPrototype[];
  requestKey: string | undefined;
  frameEditor: FrameEditor | null | undefined;
  frameEditors: FrameEditor[];
  areaInspectionFrame: string | undefined;
  screenAuthoring: boolean | undefined;
  projectDesign: ScreenDesign | null | undefined;
  projectPolicyContext: Frame | undefined;
  pmReview: PmReview | null | undefined;
  handoffFrameId: string | undefined;
  conversationResumeFrames: Record<string, string>;
}

export interface NavigationState {
  lastScreenKey: string | undefined;
  lastConversationKey: string | undefined;
  frames: Map<string, CanvasFrame>;
  selected: string | undefined;
  target: string | undefined;
  tab: 'screen' | 'ai' | 'policy' | 'prototype';
  libraryLoaded: boolean;
}

export interface ConversationState {
  messageDrafts: Map<string, string>;
  messageGuide: string;
  dialogueFeedback: Map<string, DialogueFeedback>;
  unreadResponses: Set<string>;
  dialogueArea: DialogueArea | undefined;
  activeConversationId: string | undefined;
  ready: boolean;
  dialoguePending: DialoguePending | undefined;
  policyStartFailures: Map<string, string>;
}

export interface EditState {
  screenEditing: ScreenEditing | undefined;
  pausedScreenEdits: Map<string, ScreenEditing>;
  selectedArea: DialogueArea | undefined;
  areaPoint: { x: number; y: number } | undefined;
  areaComposerOpen: boolean;
  areaPicking: boolean;
  openingAreaRequest: { area: DialogueArea; text: string } | undefined;
}

export interface PolicyState {
  referenceFrames: Map<string, string[]>;
  revisionBases: Map<string, PolicySource | CanvasPolicy | null | undefined>;
  policyRequest: PendingPolicyRequest | undefined;
  policyId: string | undefined;
  candidateId: string | undefined;
  reviewMode: 'changes' | 'source' | 'preview';
  reviewFrame: string | undefined;
  inspection: PolicyInspection | undefined;
  inspectionFailure: { frameId: string | undefined; revision: number; digest: string; message: string } | undefined;
  editingFrame: string | undefined;
  newPolicyFrame: string | undefined;
  savedDraft: { frameId: string; digest: string } | undefined;
}

export interface PreviewState {
  currentRun: PrototypeRun | undefined;
  activeExample: { frameId: string; scenario: string } | undefined;
  activeDesign: string | undefined;
  designPreviewRevision: string | undefined;
  pmSession: PmSession | undefined;
  reportedPass: string | undefined;
}

export interface Activity { busy: boolean }

export interface BridgeState {
  pendingBridgeReview: { frameId: string; reviewImportId: number | undefined; text: string } | undefined;
  bridgeImportSequence: number;
}

export const workspaceState: WorkspaceState = {
  policies: new Map(),
  state: { revision: 0, screens: {} },
  project: undefined,
  activeProjectId: undefined,
  proposals: [],
  reviewPrototypes: [],
  requestKey: undefined,
  frameEditor: undefined,
  frameEditors: [],
  areaInspectionFrame: undefined,
  screenAuthoring: undefined,
  projectDesign: undefined,
  projectPolicyContext: undefined,
  pmReview: undefined,
  handoffFrameId: undefined,
  conversationResumeFrames: {},
};

export const navigationState: NavigationState = {
  lastScreenKey: undefined,
  lastConversationKey: undefined,
  frames: new Map(),
  selected: undefined,
  target: undefined,
  tab: 'screen',
  libraryLoaded: false,
};

export const conversationState: ConversationState = {
  messageDrafts: new Map(),
  messageGuide: defaultMessageGuide,
  dialogueFeedback: new Map(),
  unreadResponses: new Set(),
  dialogueArea: undefined,
  activeConversationId: undefined,
  ready: false,
  dialoguePending: undefined,
  policyStartFailures: new Map(),
};

export const editState: EditState = {
  screenEditing: undefined,
  pausedScreenEdits: new Map(),
  selectedArea: undefined,
  areaPoint: undefined,
  areaComposerOpen: false,
  areaPicking: false,
  openingAreaRequest: undefined,
};

export const policyState: PolicyState = {
  referenceFrames: new Map(),
  revisionBases: new Map(),
  policyRequest: undefined,
  policyId: undefined,
  candidateId: undefined,
  reviewMode: 'changes',
  reviewFrame: undefined,
  inspection: undefined,
  inspectionFailure: undefined,
  editingFrame: undefined,
  newPolicyFrame: undefined,
  savedDraft: undefined,
};

export const previewState: PreviewState = {
  currentRun: undefined,
  activeExample: undefined,
  activeDesign: undefined,
  designPreviewRevision: undefined,
  pmSession: undefined,
  reportedPass: undefined,
};

export const activity: Activity = {
  busy: false,
};

export const bridgeState: BridgeState = {
  pendingBridgeReview: undefined,
  bridgeImportSequence: 0,
};
