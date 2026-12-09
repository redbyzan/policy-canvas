import type { Draft, Frame, Message, Policy } from '../../../lib/policy.mjs';
interface ScreenEdit {
  artifact: string;
  designRevision?: string;
  history: Message[];
  applied?: string;
  preview?: string;
}

interface Decision {
  digest: string;
  at: string;
}

interface ApprovalRecord {
  draft?: Draft;
  approved?: Decision | null;
  review?: Decision | null;
}

export interface ScreenWork extends ApprovalRecord {
  history: Message[];
  handoffReview?: { version: string; at: string; observed: string };
  screenEdit?: ScreenEdit;
  screenEditArchive?: ScreenEdit[];
  active?: ApprovalRecord;
  approvalHistory?: ApprovalRecord[];
  previous?: string;
  links?: (Policy & { digest: string })[];
}

export interface OperationWork {
  draft?: { source: string; digest: string };
  approved?: { digest: string; version: string; at: string } | null;
  review?: { version: string; at: string; revision: string; digest: string; observed: unknown } | null;
  handoff?: { version: string; repository: string; issue: { number: number; url: string; commit: string; folderUrl: string } };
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
  approvedAt: string;
  prototype: Pick<Draft['manifest'], 'interaction' | 'component' | 'token' | 'sample' | 'expectedAnswer'> & {
    linkedPolicies?: Pick<Policy, 'id' | 'title' | 'scenarios'>[];
  };
}

export interface AgentDevelopmentRequest {
  id: string;
  sentAt: string;
  version: string;
  brief: DevelopmentBrief & { repository: string | null };
  approvalRequired?: boolean;
  queuedAt?: string;
  openedAt?: string;
  decision?: { value: 'approved' | 'declined'; at: string };
}

export interface Workspace {
  revision: number;
  screens: Record<string, ScreenWork>;
  operations?: Record<string, OperationWork>;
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
