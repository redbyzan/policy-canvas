import type { DesignEditRule } from '../../../../lib/composer-edit.mjs';
import type { Frame, Policy, Project } from '../../../../lib/policy.mjs';
import type { ReviewPrototype } from '../../../../lib/review-prototype.mjs';
import type { ScreenDesign } from '../../../../lib/screen-authoring.mjs';
import type { ProjectEntry } from '../project-registry.js';
import type { Proposal } from '../project.js';
import type { Workspace } from '../workspace.js';

type FetchImpl = (input: string, init?: RequestInit) => Promise<Response>;
export type WorkspaceRequestError = Error & { status: number };

type ClientOptions = {
  projectUrl: (path: string) => string;
  getState: () => Pick<Workspace, 'revision'>;
  getRequestKey: () => string;
  getSelected: () => string | null | undefined;
  fetchImpl?: FetchImpl;
};

export type WorkspaceSnapshot = {
  state: Workspace;
  project: Project | null;
  requestKey: string;
  frameEditor: DesignEditRule | null;
  activeProject: string;
  proposals?: Proposal[];
  reviewPrototypes?: ReviewPrototype[];
  frameEditors?: DesignEditRule[];
  areaInspectionFrame: string | null;
  screenAuthoring: boolean;
  projectPolicyContext: Frame;
  design?: ScreenDesign;
  handoffEnabled: boolean;
  policies: Policy[];
  projects: ProjectEntry[];
  buildState: 'ready' | 'absent' | 'invalid';
  pmReview?: { frameId: string; commit: string; source: string; policyRevision: string; comparison?: string; reviewBridge: boolean } | null;
  conversationFrames?: Frame[];
  conversationResumeFrames?: Record<string, string>;
};

export function createWorkspaceClient({
  projectUrl, getState, getRequestKey, getSelected,
  fetchImpl = (input, init) => fetch(input, init),
}: ClientOptions) {
  async function request<Result = unknown>(path: string, body?: Record<string, unknown> | null, signal?: AbortSignal): Promise<Result> {
    const response = await fetchImpl(projectUrl(path), body ? {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Policy-Session': getRequestKey() },
      body: JSON.stringify({ revision: getState().revision, frameId: getSelected(), ...body }), signal,
    } : undefined);
    if (response.status === 401) throw new Error('이 브라우저에서 기기를 다시 연결해 주세요.');
    const data = await response.json() as Result & { error?: string };
    if (!response.ok) throw Object.assign(new Error(data.error || '요청이 완료되지 않았습니다.'), { status: response.status });
    return data;
  }
  return {
    request,
    loadSnapshot: ({ conversationLibrary, pmMode }: { conversationLibrary?: boolean; pmMode?: boolean }): Promise<WorkspaceSnapshot> =>
      request<WorkspaceSnapshot>('/api/workspace' + (conversationLibrary ? '?view=conversations' : pmMode ? '?review=pm' : '')),
  };
}

// Applies the same defaults start() used when reading a workspace snapshot.
export function readWorkspaceSnapshot(snapshot: WorkspaceSnapshot) {
  const { state, project, requestKey, frameEditor } = snapshot;
  return {
    state, project, requestKey, frameEditor,
    activeProjectId: snapshot.activeProject,
    proposals: snapshot.proposals ?? [],
    reviewPrototypes: Array.isArray(snapshot.reviewPrototypes) ? snapshot.reviewPrototypes : [],
    frameEditors: snapshot.frameEditors ?? (frameEditor ? [frameEditor] : []),
    areaInspectionFrame: snapshot.areaInspectionFrame,
    screenAuthoring: snapshot.screenAuthoring,
    projectPolicyContext: snapshot.projectPolicyContext,
  };
}
