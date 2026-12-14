export type CanvasLocation = Pick<Location, 'pathname' | 'search' | 'href'>;
export type CanvasHistoryApi = Pick<History, 'state' | 'back' | 'pushState' | 'replaceState'>;

export function readCanvasRoute(location: Pick<Location, 'pathname' | 'search'>) {
  const projectPath = /^\/p\/[a-z0-9-]+(?=\/|$)/.exec(location.pathname)?.[0] ?? '';
  const projectUrl = (path: string) => projectPath + path;
  const params = new URLSearchParams(location.search);
  return {
    projectPath, projectUrl,
    conversationLibrary: location.pathname === projectUrl('/conversations'),
    pmMode: params.get('review') === 'pm',
    openDialogueOnLoad: params.get('panel') === 'ai' || params.get('chat') === 'center' || params.has('conversation'),
    reviewLinkScreen: params.get('panel') === 'policy' ? params.get('screen') : null,
    reviewLinkDigest: params.get('draft'),
  };
}

export function createCanvasHistory({ location, history }: { location: CanvasLocation; history: CanvasHistoryApi }) {
  return {
    requestedConversation: () => new URLSearchParams(location.search).get('conversation'),
    requestedScreen: () => new URLSearchParams(location.search).get('screen'),
    search: () => new URLSearchParams(location.search),
    fromConversationList: () => Boolean(history.state?.fromConversationList),
    back: () => history.back(),
    push: (url: string | URL, state?: unknown) => history.pushState(state, '', url),
    replace: (url: string | URL) => history.replaceState(history.state, '', url),
    replaceClean: (url: string | URL) => history.replaceState(null, '', url),
    currentUrl: () => new URL(location.href),
  };
}
