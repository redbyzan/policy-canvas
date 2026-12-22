import type { ScreenSelection } from './screen-selection.mjs';

export interface Frame {
  id: string;
  title: string;
  surface: string;
  device?: string;
  notes?: string;
  imageUrl?: string;
  width?: number;
  height?: number;
  commit?: string;
  artifact?: string;
  capture?: boolean;
  html?: boolean;
  component?: string;
  policyIds: string[];
  sources?: { path: string; sha256: string }[];
}

export interface Policy {
  id: string;
  title: string;
  markdown: string;
  status?: string;
  source?: string;
  scenarios?: unknown[];
}

export interface ProjectInventory {
  commit: string;
  policyCommit: string;
  screens: number;
  total: number;
  registeredPolicies: number;
  registeredWithoutScreen: unknown[];
  withoutPolicy: number;
}

export interface Project {
  artifact: string;
  commit: string;
  offlineHandoff?: { frameId: string };
  name?: string;
  canvas?: { board: string; demo?: string };
  contract?: typeof contract;
  inventory?: ProjectInventory;
  components?: { title: string; catalog: string; frames: string[] }[];
  designEdit?: unknown;
  /** Optional, unvalidated registration list; the server exposes only validated entries separately. */
  reviewPrototypes?: unknown;
  htmlScreens?: { frameId: string; sha256: string; regions?: unknown; spacing?: unknown }[];
}

export interface PolicySource {
  id: string;
  title: string;
  markdown: string;
  digest: string;
}

export interface DraftManifest {
  interaction: string;
  artifact: string;
  commit: string;
  frameId?: string;
  component?: string;
  token?: string;
  sample?: string;
  expectedAnswer?: string;
  base?: Pick<PolicySource, 'id' | 'digest'>;
}

export interface Draft {
  title: string;
  source: string;
  manifest: DraftManifest;
  digest: string;
  input?: Record<string, string>;
  base?: PolicySource;
}

export interface Attachment {
  name: string;
  kind: 'image' | 'document';
  previewId?: string;
}

export interface Message {
  role: 'user' | 'assistant';
  text: string;
  createdAt?: string;
  model?: string;
  recommendedPolicyId?: string | null;
  draftReady?: boolean;
  followUp?: string;
  sources?: { kind: string; label: string; version: string;
    web?: { url: string; observedAt: string; status: 'text' | 'empty'; deliveredBytes: number;
      truncation: 'none' | 'per_source' | 'batch_total'; excerpt?: string }; preview?: {
    url: string; capturedAt: string; viewport: { width: number; height: number }; sha256: string; bytes: number;
    status?: 'saved' | 'unavailable'; reason?: 'capacity' | 'storage' } }[];
  replyKind?: 'answer' | 'scope';
  scopeRequestId?: string;
  previewResult?: 'changed' | 'unchanged';
  policyRequest?: { id: string; frameId: string; text: string; area?: ScreenSelection };
  attachments?: Attachment[];
}

export const contract: { component: string; token: string; interaction: string };
export const documentFields: readonly string[];
export const documentInteraction: string;
export const expectedAnswer: string;
export function hash(value: string | Buffer): string;
export function draftFrom(proposal: unknown, project: Project | null, frame?: Frame): Draft;
export function policyTextFrom(proposal: unknown): { title: string; source: string; input: Record<string, string> };
export function documentDraftFrom(proposal: unknown, project: Project | null, frame: Frame, base?: PolicySource): Draft;
export function buildPrompt(history: Message[], intent: 'chat' | 'propose', draft: Draft | undefined, frame: Frame, documentOnly?: boolean, context?: object,
  useContextTools?: boolean, visualTool?: boolean): string;
export function normalizeFollowUp(value: unknown): string | undefined;
