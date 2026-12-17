import {
  conversationLibrary,
  notice,
  openDialogueOnLoad,
  pageParams,
  pmMode,
  projectUrl,
  reviewLinkScreen,
  ui,
  workspace,
  workspaceClient,
  boardTransport,
  canvasHistory,
} from './canvas-context.js';
import { navigationState, workspaceState, type CanvasFrame } from './canvas-state.js';
import type { WorkspaceSnapshot } from './canvas-workspace.js';
import type { createNavigation } from './canvas-navigation.js';

type Options = {
  composerCommands: { loadModels: () => Promise<unknown> };
  conversationsCommands: {
    renderConversationLibraryDetail: () => void;
    renderConversationLibrary: () => void;
    activateConversation: (id: string) => boolean;
    restoreConversation: () => boolean;
  };
  creationCommands: { renderCreationControls: () => void };
  deliveryCommands: {
    openDevelopmentApproval: (id: string) => Promise<void>;
    openDevelopmentInbox: (id: string) => void;
  };
  navigationCommands: Pick<ReturnType<typeof createNavigation>, 'compact' | 'select' | 'openTab' | 'openBridgeFrame' | 'setZoom'>;
  policyCommands: { restorePolicyRequest: (frameId: string | undefined) => void };
  reviewCommands: {
    setInlinePolicy: (id: string, source: string) => void;
    openLinkedReview: (frameId: string | undefined) => void;
  };
  shellCommands: { renderWork: () => void };
};

type StartOptions = { connect?: boolean; create?: boolean };
type BoardReady = { frames?: CanvasFrame[]; compact?: unknown; selected?: string; zoom?: string };

export function createStartup({
  composerCommands,
  conversationsCommands,
  creationCommands,
  deliveryCommands,
  navigationCommands,
  policyCommands,
  reviewCommands,
  shellCommands,
}: Options) {
  let emptyStartToken = 0;
  let verifiedDevice = false;
  let boardReopening = false;
  let reviewLinkHandled = false;

  function resetEmptyStart() {
    emptyStartToken++;
    for (const id of ['frame-start-actions', 'frame-connect-build', 'frame-create-screen', 'frame-start-policy', 'frame-start-error']) ui[id]!.hidden = true;
  }

  function canvasLoadError(message: string) {
    boardTransport.clearTimer();
    resetEmptyStart();
    ui['frame-message']!.textContent = message;
    ui['frame-retry']!.hidden = false;
    ui['frame-list']!.hidden = !workspaceState.project?.canvas;
    ui['frame-empty']!.hidden = false;
  }

  // Known empty states: no build connected, or a healthy board with zero frames.
  function showEmptyStart(message: string, { connect = false, create = false }: StartOptions = {}) {
    boardTransport.clearTimer();
    resetEmptyStart();
    ui['frame-message']!.textContent = message;
    ui['frame-retry']!.hidden = true;
    ui['frame-list']!.hidden = true;
    ui['frame-create-screen']!.hidden = !create;
    ui['frame-connect-build']!.hidden = !connect;
    ui['frame-start-policy']!.hidden = create && !connect;
    ui['frame-start-policy']!.className = connect || create ? 'secondary' : 'primary';
    ui['frame-start-actions']!.hidden = false;
    ui['frame-empty']!.hidden = false;
  }

  async function showMissingBuild(projectId: string) {
    resetEmptyStart();
    ui['frame-message']!.textContent = '연결할 화면 빌드를 확인하고 있습니다.';
    ui['frame-retry']!.hidden = true;
    ui['frame-list']!.hidden = true;
    const token = emptyStartToken;
    let candidates = false;
    try {
      const response = await fetch('/api/projects/' + encodeURIComponent(projectId) + '/settings', {
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error('settings');
      const settings = await response.json() as { builds?: unknown[] };
      candidates = Array.isArray(settings.builds) && settings.builds.length > 0;
    } catch { /* candidates unknown: the policy-only start stays the only action */ }
    if (token !== emptyStartToken) return;
    (ui['frame-connect-build']! as HTMLAnchorElement).href = '/p/' + encodeURIComponent(projectId) + '/settings#setting-build';
    showEmptyStart('화면 빌드가 연결되지 않았습니다.', { connect: candidates });
  }

  function openBoard(retry = false, requestedScreen?: string) {
    boardTransport.open({
      retry, requestedScreen, requestedFromUrl: canvasHistory.requestedScreen,
      onLoadTimeout: () => canvasLoadError('캔버스 화면이 아직 열리지 않았습니다.'),
      onBeforeLoad: () => {
        reviewLinkHandled = false;
        ui['frame-message']!.textContent = '제품 화면을 불러오고 있습니다.';
        ui['frame-retry']!.hidden = true;
        resetEmptyStart();
        ui['frame-list']!.hidden = true;
        ui['frame-empty']!.hidden = false;
      },
    });
  }

  async function start(retry = false, requestedScreen?: string) {
    if (boardReopening) return;
    boardReopening = true;
    try {
      const snapshot: WorkspaceSnapshot = await workspaceClient.loadSnapshot({ conversationLibrary, pmMode });
      ({ state: workspaceState.state, requestKey: workspaceState.requestKey, frameEditor: workspaceState.frameEditor } = snapshot);
      workspaceState.project = snapshot.project ?? undefined;
      workspaceClient.connect(snapshot);
      const developmentApproval = pageParams.get('developmentApproval');
      if (developmentApproval && /^dev-[a-f0-9]{32}$/.test(developmentApproval)) {
        document.title = '개발 승인 요청 · 정책 캔버스';
        await deliveryCommands.openDevelopmentApproval(developmentApproval);
        return;
      }
      workspaceState.activeProjectId = snapshot.activeProject;
      workspaceState.proposals = snapshot.proposals ?? [];
      workspaceState.reviewPrototypes = Array.isArray(snapshot.reviewPrototypes) ? snapshot.reviewPrototypes : [];
      workspaceState.frameEditors = snapshot.frameEditors ?? (workspaceState.frameEditor ? [workspaceState.frameEditor] : []);
      workspaceState.areaInspectionFrame = snapshot.areaInspectionFrame;
      workspaceState.screenAuthoring = snapshot.screenAuthoring;
      workspaceState.projectPolicyContext = snapshot.projectPolicyContext;
      creationCommands.renderCreationControls();
      workspaceState.projectDesign = snapshot.design;
      workspaceState.handoffFrameId = snapshot.handoffEnabled ? workspaceState.project?.offlineHandoff?.frameId : undefined;
      workspaceState.pmReview = snapshot.pmReview;
      if (workspaceState.pmReview) {
        reviewCommands.setInlinePolicy('pm-source', workspaceState.pmReview.source);
      }
      if (snapshot.projects?.length) {
        const select = ui['project-select']! as unknown as HTMLSelectElement;
        const active = snapshot.projects.find(item => item.id === snapshot.activeProject);
        if (active) {
          navigationState.lastScreenKey = 'policy-canvas.screen.' + active.id;
          navigationState.lastConversationKey = 'policy-canvas.conversation.' + active.id;
          select.replaceChildren(...snapshot.projects.map(item => new Option(item.name, item.id)));
          select.value = active.id;
          const repositoryLink = ui['project-repository']! as HTMLAnchorElement;
          repositoryLink.hidden = !active.repository;
          if (active.repository) repositoryLink.href = 'https://github.com/' + active.repository;
          else repositoryLink.removeAttribute('href');
          (ui['project-settings']! as HTMLAnchorElement).href = '/p/' + active.id + '/settings';
          repositoryLink.title = active.repository ?? '';
          ui['project-repository']!.setAttribute('aria-label', active.name + ' 개발 요청 대상 저장소');
          ui['project-settings']!.hidden = false;
          ui['project-subtitle']!.hidden = true;
          ui['project-switcher']!.hidden = false;
        }
      }
      for (const policy of snapshot.policies ?? []) workspaceState.policies.set(policy.id, policy);
      ui['project-subtitle']!.textContent = workspaceState.project?.inventory ?
        workspaceState.project.name + ' · 화면 ' + workspaceState.project.inventory.total + '개' : workspaceState.project?.name || '프로젝트 연결 대기';
      if (conversationLibrary) {
        workspaceState.conversationResumeFrames = snapshot.conversationResumeFrames ?? {};
        navigationState.frames.clear();
        for (const frame of snapshot.conversationFrames ?? []) navigationState.frames.set(frame.id, frame);
        navigationState.libraryLoaded = true;
        ui['conversation-library-project']!.textContent = snapshot.projects?.find(item => item.id === snapshot.activeProject)?.name ?? workspaceState.project?.name ?? '';
        const params = canvasHistory.search();
        const preferredScreen = requestedScreen ?? params.get('screen');
        if (workspace!.hasAttribute('data-library-detail')) {
          conversationsCommands.renderConversationLibraryDetail();
          shellCommands.renderWork();
        } else {
          if (preferredScreen && navigationState.frames.has(preferredScreen)) navigationState.selected = preferredScreen;
          const id = params.get('conversation');
          if (id && !conversationsCommands.activateConversation(id)) notice('이 프로젝트에서 해당 대화를 찾지 못했습니다.', true);
        }
        conversationsCommands.renderConversationLibrary();
      } else if (workspaceState.project?.canvas) openBoard(retry, requestedScreen);
      else if (snapshot.buildState === 'absent') await showMissingBuild(snapshot.activeProject);
      else canvasLoadError('연결된 화면 빌드를 열지 못했습니다. 프로젝트 설정에서 화면 빌드를 확인해 주세요.');
      const inboxRequest = pageParams.get('inbox');
      if (!retry && inboxRequest && /^dev-[a-f0-9]{32}$/.test(inboxRequest)) deliveryCommands.openDevelopmentInbox(inboxRequest);
      if (!retry && pageParams.get('outbox') === '1') ui['open-development-outbox']!.click();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (conversationLibrary) {
        ui['conversation-library-status']!.textContent = message;
        ui['conversation-library-retry']!.hidden = false;
      } else canvasLoadError(message);
    } finally {
      boardReopening = false;
    }
    if (!retry) await composerCommands.loadModels().catch((error: Error) => notice(error.message, true));
  }

  const boardMessages = {
    'board:ready'(item: BoardReady) {
      if (!Array.isArray(item.frames)) return;
      navigationState.frames.clear();
      for (const frame of item.frames) navigationState.frames.set(frame.id, frame);
      navigationCommands.compact(item.compact);
      if (!(navigationState.selected && navigationState.frames.has(navigationState.selected))) navigationState.selected = undefined;
      navigationCommands.select(item.selected);
      if (!navigationState.frames.size) {
        boardTransport.clearTimer();
        if (Object.keys(workspaceState.state.canvasFiles ?? {}).length) {
          resetEmptyStart();
          ui['frame-empty']!.hidden = true;
        } else showEmptyStart('보드가 비어 있습니다.', { create: Boolean(workspaceState.screenAuthoring) });
        shellCommands.renderWork();
      }
      if (reviewLinkScreen && !reviewLinkHandled) {
        reviewLinkHandled = true;
        if (navigationState.selected === reviewLinkScreen) {
          policyCommands.restorePolicyRequest(navigationState.selected);
          navigationCommands.openTab('policy');
          reviewCommands.openLinkedReview(navigationState.selected);
        }
        else notice('검수 링크에서 지정한 화면을 찾지 못했습니다.', true, true);
      }
      navigationCommands.setZoom(item.zoom || '—');
      creationCommands.renderCreationControls();
    },
    'board:visible'() {
      boardTransport.clearTimer();
      if (navigationState.frames.size || Object.keys(workspaceState.state.canvasFiles ?? {}).length) {
        resetEmptyStart();
        ui['frame-empty']!.hidden = true;
      }
      if (!boardTransport.isVisible()) {
        boardTransport.markVisible(true);
        if (!reviewLinkScreen && openDialogueOnLoad && navigationState.selected && !conversationsCommands.restoreConversation()) navigationCommands.openTab('ai');
        navigationCommands.openBridgeFrame();
      }
      if (!verifiedDevice && location.hostname === 'canvas.reord.kr') {
        verifiedDevice = true;
        fetch('/_device/ready', { method: 'POST' }).catch(() => { verifiedDevice = false; });
      }
    },
    'board:image-error'() { if (!ui['frame-empty']!.hidden) canvasLoadError('첫 화면을 불러오지 못했습니다.'); },
  };

  function mount() {
    document.body.toggleAttribute('data-conversation-library', conversationLibrary);

    (ui['frame-list']! as HTMLAnchorElement).href = projectUrl('/screens');

    ui['canvas-create-actions']!.hidden = conversationLibrary;

    (document.getElementById('project-tools') as HTMLAnchorElement).href = projectUrl('/tools');

    document.querySelector<HTMLAnchorElement>('.identity')!.href = projectUrl('/');

    (ui['project-work-link']! as HTMLAnchorElement).href = projectUrl('/work');

    (ui['development-work-link']! as HTMLAnchorElement).href = projectUrl('/work#requests');

    (ui['conversation-library-full']! as HTMLAnchorElement).href = projectUrl('/conversations');

    if (conversationLibrary) {
      document.title = 'AI 대화 목록 · 정책 캔버스';
      ui['conversation-library-canvas']!.hidden = false;
      (ui['conversation-library-canvas']! as HTMLAnchorElement).href = projectUrl('/canvas');
      ui['conversation-library']!.hidden = false;
      ui['conversation-library-empty']!.hidden = false;
      ui['conversation-library-detail']!.hidden = false;
      ui.inspector!.setAttribute('aria-labelledby', 'conversation-library-detail-title');
      workspace!.append(ui.notice);
      window.addEventListener('pageshow', event => { if (event.persisted) void start(true); });
    }

    ui['project-select']!.addEventListener('change', event => {
      const value = (event.target as HTMLSelectElement).value;
      if (/^[a-z0-9-]{1,64}$/.test(value)) location.assign('/p/' + value + (conversationLibrary ? '/conversations' : '/canvas'));
    });

    ui['frame-retry']!.addEventListener('click', () => start(true));
  }

  return {
    boardMessages,
    canvasLoadError,
    mount,
    start,
  };
}
