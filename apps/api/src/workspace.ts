import type { PolicyStory, PolicyStoryPlan } from '../../../lib/policy-story.mjs';
import type { CanvasFile } from '../../../lib/canvas-files.mjs';
import type { Draft, Frame, Message, Policy } from '../../../lib/policy.mjs';
import type { DesignEditRule, HtmlAreaPatch, RepeatedAreaCandidate, RepeatedAreaChange, ScreenEditValue } from '../../../lib/composer-edit.mjs';
import type { AreaViewControl, ScreenSelection } from '../../../lib/screen-selection.mjs';
import type { ScreenDesign, ScreenSpec, WorkflowForm } from '../../../lib/screen-authoring.mjs';
interface ScreenEdit {
  artifact: string;
  designRevision?: string;
  history: Message[];
  applied?: ScreenEditValue;
  preview?: ScreenEditValue;
  repeatAuthorizations?: RepeatedAreaChange[];
  pendingRepeatEdit?: {
    id: string;
    target: string;
    candidates: RepeatedAreaCandidate;
    baseline: string;
    single?: ScreenEditValue;
    all?: HtmlAreaPatch;
    allReply: string;
    answer: Message;
  };
  resume?: { selection: ScreenSelection; view?: AreaViewControl[]; mode?: 'manual' | 'ai' };
}

interface Decision {
  digest: string;
  at: string;
  /** Audit details assigned by the server for authenticated channels; absent on earlier records. */
  actor?: string;
  channel?: 'cli';
  projectId?: string;
  screenId?: string;
}

interface ApprovalRecord {
  draft?: Draft;
  approved?: Decision | null;
  review?: Decision | null;
}

interface SourcePolicyReference {
  frameId: string;
  title: string;
  source: string;
  digest: string;
}

export interface PrototypeVerification {
  prototypeId: string;
  passed: boolean;
  cases: { id: string; label: string; expected: string; observed: string; passed: boolean }[];
  at: string;
  // The exact approved policy version and HTML a result belongs to; kept after invalidation.
  version: { draftDigest: string; artifact: string };
}

export interface ConversationContent {
  history: Message[];
  screenProposal?: { id: string; catalog: string; build: string; artifact: string; spec: ScreenSpec; policySource?: string;
    policyDigest?: string; sourcePolicy?: SourcePolicyReference };
  screenReceipt?: { id: string; title: string };
  canvasFileId?: string;
  canvasFilePurpose?: 'screen' | 'policy';
  workflowPolicy?: { title: string; source: string; digest: string; story?: PolicyStory; journey?: string[] };
  prototypeProposal?: { id: string; title: string; form: WorkflowForm; screenId: string; draftDigest: string; artifact: string };
  prototypeReceipt?: { id: string; title: string; frameId: string };
  prototypeVerification?: PrototypeVerification;
  prototypeVerifications?: PrototypeVerification[];
}

export interface RegisteredPrototype {
  id: string;
  title: string;
  conversationId: string;
  frameId: string;
  form: WorkflowForm;
  draftDigest: string;
  artifact: string;
  registeredAt: string;
}

export interface PolicyAuthoring {
  selection?: ScreenSelection;
  designRevision?: string;
  /** Server-computed digest of the design source; absent when the conversation has no design. */
  snapshotDigest?: string;
  design?: { artifact: string; revision: string; label: string; preview?: ScreenEditValue; applied?: ScreenEditValue };
  pending?: { action: 'create' | 'revise'; draftDigest?: string; approvedAt?: string; question: string };
  openQuestions?: string[];
  /** Bounded saved design intent captured with the snapshot. */
  designIntent?: string[];
  /** Explicit user statements only, oldest first; kept beyond the prompt's last-16 window. */
  requirements?: { text: string; at: string; question?: string }[];
  requestId?: string;
  /** Digest of the draft this conversation created or revised. */
  draftDigest?: string;
}

export interface Conversation extends ConversationContent {
  projectChat?: true;
  policyAuthoring?: PolicyAuthoring;
  proposedStory?: PolicyStoryPlan & { digest: string; historyLength: number };
  id: string;
  frameId: string;
  frameTitle: string;
  updatedAt: string;
  references?: string[];
  basePolicyId?: string;
  /** Snapshot-only: the registered runtime belongs to the current approved screen. */
  prototypeCurrent?: boolean;
  prototypeProposalCurrent?: boolean;
}

export interface ScreenWork extends ApprovalRecord, ConversationContent {
  declinedDrafts?: Record<string, Decision>;
  sourcePolicy?: SourcePolicyReference;
  handoffReview?: { version: string; at: string; observed: string };
  screenEdit?: ScreenEdit;
  screenEditArchive?: ScreenEdit[];
  areaRules?: (DesignEditRule & { artifact: string })[];
  active?: ApprovalRecord;
  approvalHistory?: ApprovalRecord[];
  previous?: string;
  /** Unapproved drafts replaced by an explicit revision, newest last. */
  draftRevisions?: { draft: Draft; at: string }[];
  links?: (Policy & { digest: string })[];
}

export interface CreatedScreen {
  frame: Frame;
  html: string;
  regions: DesignEditRule[];
  design: ScreenDesign;
  sourceFrame?: string;
  sourceConversation?: string;
  sourcePolicyDraft?: string;
  workflowForm?: WorkflowForm;
  policyDigest?: string;
  developmentRequired?: boolean;
}

export interface DeletedScreen {
  title: string;
  deletedAt?: string;
  created?: CreatedScreen;
  prototypes?: Record<string, RegisteredPrototype>;
  outputs?: Record<string, Pick<ConversationContent, 'screenReceipt' | 'prototypeProposal' | 'prototypeReceipt' | 'prototypeVerification'> & {
    policyDigest?: string;
  }>;
  legacyReceipts?: Record<string, NonNullable<ConversationContent['screenReceipt']>>;
}

export interface OperationWork {
  draft?: { source: string; digest: string };
  approved?: { digest: string; version: string; at: string } | null;
  review?: { version: string; at: string; revision: string; digest: string; observed: unknown } | null;
  handoff?: { version: string; repository: string; issue: { number: number; url: string; commit: string; folderUrl: string } };
}

export type BatchScenario = Record<'scenario' | 'given' | 'when' | 'then', string>;

export interface BatchScreen {
  screen: DevelopmentBrief['screen'];
  build: DevelopmentBrief['build'];
}

export interface BatchPolicy {
  title: string;
  scope: BatchScreen[];
  source: string;
  requirement: string;
  story?: PolicyStory;
  journey?: string[];
  tasks: { frameId: string; instruction: string; contribution?: string }[];
  digest: string;
  approvedAt?: string;
}

export interface BatchStoryDiscussion {
  buildVersion: string;
  history: Message[];
  proposal?: PolicyStoryPlan & { digest: string };
}

export interface DevelopmentBrief {
  formatVersion: 1;
  project: { id: string; name: string };
  screen: Pick<Frame, 'id' | 'title' | 'device' | 'surface' | 'notes'>;
  build: { commit: string; artifact: string };
  title: string;
  gherkin: string;
  digest: string;
  sourceSha256: string;
  approvedAt?: string;
  batch?: Pick<BatchPolicy, 'scope' | 'tasks' | 'story'>;
  change?: import('./screen-change.js').ScreenChange & { reviewedAt: string };
  prototype: Pick<Draft['manifest'], 'interaction' | 'component' | 'token' | 'sample' | 'expectedAnswer'> & {
    linkedPolicies?: Pick<Policy, 'id' | 'title' | 'scenarios'>[];
  };
}

export interface DevelopmentCompletion {
  commit: string;
  files: string[];
  at: string;
  actor: string;
}

export interface DevelopmentEvidence {
  id: string;
  name: string;
  mime: 'text/html' | 'image/png' | 'image/jpeg' | 'image/webp';
  size: number;
}

export interface AgentDevelopmentRequest {
  id: string;
  sentAt: string;
  version: string;
  brief: DevelopmentBrief & { repository: string | null };
  approvalRequired?: boolean;
  codexRecipient?: string | null;
  pending?: boolean;
  changeTarget?: string;
  queuedAt?: string;
  queuedWithApprovalLink?: boolean;
  openedAt?: string;
  decision?: { value: 'approved' | 'declined'; at: string; codexHandoff?: { threadId: string; queuedAt?: string } };
  completion?: DevelopmentCompletion;
  evidence?: DevelopmentEvidence[];
}

export interface Workspace {
  canvasFiles?: Record<string, CanvasFile>;
  revision: number;
  screens: Record<string, ScreenWork>;
  operations?: Record<string, OperationWork>;
  createdScreens?: Record<string, CreatedScreen>;
  deletedScreens?: Record<string, DeletedScreen>;
  prototypes?: Record<string, RegisteredPrototype>;
  conversations?: Record<string, Conversation>;
  batchStories?: Record<string, BatchStoryDiscussion>;
  batchPolicies?: Record<string, BatchPolicy>;
  approvedBatchPolicies?: Record<string, BatchPolicy>;
  unlinkedPolicyDrafts?: Record<string, { id: string; title: string; source: string; input: Record<string, string> }>;
  developmentRequests?: Record<string, AgentDevelopmentRequest>;
  developmentRequestHistory?: Record<string, AgentDevelopmentRequest>;
}

type LegacyWorkspace = ScreenWork & Pick<Workspace, 'revision'> & { id?: unknown; issue?: unknown };

export function readWorkspace(saved: Workspace | LegacyWorkspace): Workspace {
  if ('screens' in saved && saved.screens) {
    return saved;
  }
  const { revision, id: _id, issue: _issue, ...legacy } = saved as LegacyWorkspace;
  return { revision, screens: Object.hasOwn(legacy, 'draft') || legacy.history?.length ? { layout: legacy } : {} };
}
