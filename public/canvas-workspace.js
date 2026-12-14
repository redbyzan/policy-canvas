export function createWorkspaceClient({
  projectUrl,
  getState,
  getRequestKey,
  getSelected,
  fetchImpl = (...args) => fetch(...args),
}) {
  async function request(path, body, signal) {
    const response = await fetchImpl(projectUrl(path), body ? {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Policy-Session': getRequestKey() },
      body: JSON.stringify({ revision: getState().revision, frameId: getSelected(), ...body }), signal,
    } : undefined);
    if (response.status === 401) throw new Error('이 브라우저에서 기기를 다시 연결해 주세요.');
    const data = await response.json();
    if (!response.ok) throw Object.assign(new Error(data.error || '요청이 완료되지 않았습니다.'), { status: response.status });
    return data;
  }
  return {
    request,
    loadSnapshot: ({ conversationLibrary, pmMode }) =>
      request('/api/workspace' + (conversationLibrary ? '?view=conversations' : pmMode ? '?review=pm' : '')),
  };
}

// Applies the same defaults start() used when reading a workspace snapshot.
export function readWorkspaceSnapshot(snapshot) {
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
