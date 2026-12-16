import type { Frame, Project } from '../../../../lib/policy.mjs';
import type { ReviewPrototype } from '../../../../lib/review-prototype.mjs';
import type { ScreenDesign } from '../../../../lib/screen-authoring.mjs';
import type { ProjectEntry } from '../project-registry.js';
import type { Proposal } from '../project.js';
import type { Workspace } from '../workspace.js';
import type { CanvasFrame, CanvasPolicy, FrameEditor, WorkspaceState } from './canvas-state.js';

type WorkspaceIdentity = {
  activeProject: string;
  state: Pick<Workspace, 'revision'>;
  project: Project | null;
  requestKey: string;
  projects?: ProjectEntry[];
  design?: ScreenDesign | null;
};

/** Full `/api/workspace` payload the startup controller applies to browser state. */
export type WorkspaceSnapshot = Omit<WorkspaceIdentity, 'state'> & {
  state: Workspace;
  frameEditor?: FrameEditor | null;
  frameEditors?: FrameEditor[];
  proposals?: Proposal[];
  reviewPrototypes?: ReviewPrototype[];
  areaInspectionFrame?: string;
  screenAuthoring?: boolean;
  projectPolicyContext?: Frame;
  handoffEnabled?: boolean;
  pmReview?: WorkspaceState['pmReview'];
  policies?: CanvasPolicy[];
  buildState?: 'ready' | 'absent' | 'invalid';
  conversationResumeFrames?: Record<string, string>;
  conversationFrames?: CanvasFrame[];
};

type ClientOptions = {
  projectUrl: (path: string) => string;
  getState: () => Pick<Workspace, 'revision'>;
  getRequestKey: () => string;
  setRequestKey: (key: string) => void;
  getSelected: () => string | null | undefined;
  fetchImpl?: typeof fetch;
};

export function createWorkspaceClient({
  projectUrl, getState, getRequestKey, setRequestKey, getSelected,
  fetchImpl = (input, init) => fetch(input, init),
}: ClientOptions) {
  let source: string | undefined;
  function identity(snapshot: WorkspaceIdentity) {
    const record = snapshot.projects?.find(item => item.id === snapshot.activeProject);
    return JSON.stringify([snapshot.activeProject, snapshot.project?.commit, snapshot.project?.artifact,
      record?.repository, snapshot.design?.version]);
  }

  async function refreshWorkspaceSession(signal?: AbortSignal) {
    const snapshot = await request<WorkspaceIdentity>('/api/workspace', undefined, signal);
    if (!source || identity(snapshot) !== source || typeof snapshot.requestKey !== 'string') {
      throw new Error('프로젝트 연결이 변경되었습니다. 현재 프로젝트를 다시 열어 주세요.');
    }
    setRequestKey(snapshot.requestKey);
    return snapshot.state.revision;
  }

  async function request<Result = unknown>(path: string, body?: Record<string, unknown> | null, signal?: AbortSignal): Promise<Result> {
    const payload = body && { revision: getState().revision, frameId: getSelected(), ...body };
    async function send() {
      const response = await fetchImpl(projectUrl(path), payload ? {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Policy-Session': getRequestKey() },
        body: JSON.stringify(payload), signal,
      } : { signal });
      if (response.status === 401) throw new Error('이 브라우저에서 기기를 다시 연결해 주세요.');
      const data = await response.json() as Result & { error?: string; code?: string };
      if (!response.ok) throw Object.assign(new Error(data.error || '요청이 완료되지 않았습니다.'),
        { status: response.status, code: data.code });
      return data;
    }

    try { return await send(); }
    catch (error) {
      // Confirmations also need a fresh review signature.
      if (!payload || ('reviewVersion' in payload && payload.reviewVersion) ||
          !(error instanceof Error) || !('code' in error) || error.code !== 'workspace_session_changed') throw error;
      if (await refreshWorkspaceSession(signal) !== payload.revision) {
        throw new Error('프로젝트에 새 변경이 있습니다. 화면을 다시 열어 확인해 주세요.');
      }
      return send();
    }
  }

  return {
    request,
    refreshWorkspaceSession,
    connect: (snapshot: WorkspaceIdentity) => { source = identity(snapshot); },
    loadSnapshot: ({ conversationLibrary, pmMode }: { conversationLibrary?: boolean; pmMode?: boolean }) =>
      request<WorkspaceSnapshot>('/api/workspace' + (conversationLibrary ? '?view=conversations' : pmMode ? '?review=pm' : '')),
  };
}
