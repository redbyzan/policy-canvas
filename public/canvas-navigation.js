import { mountCanvasNavigation } from './canvas-react/canvas.js';
import { boardTransport } from './canvas-context.js';
import {
  board,
  boardAction,
  conversationLibrary,
  policyTarget,
  projectUrl,
  ui,
  workspace,
} from './canvas-context.js';
import {
  bridgeState,
  editState,
  navigationState,
  policyState,
  previewState,
  workspaceState,
} from './canvas-state.js';

export function createNavigation({ areaCommands, composerCommands, conversationsCommands, shellCommands, testsCommands }) {
  const chatResize = ui['chat-resize'];
  const chatWidthKey = 'policy-canvas.tablet-chat-width';
  const minChatWidth = 320;
  let preferredChatWidth = minChatWidth;
  let chatDrag;
  const panels = ['screen', 'policy', 'prototype', 'ai'];
  let navigationView;

  function setProperties(open) {
    if (!open && navigationState.tab === 'ai' && workspace.hasAttribute('data-properties')) conversationsCommands.saveHistoryPosition();
    workspace.toggleAttribute('data-properties', open);
    updatePanelControls();
  }

  function updatePanelControls() {
    const compactCanvas = document.body.hasAttribute('data-compact');
    const expanded = workspace.hasAttribute('data-properties');
    navigationView.set({
      chatOpen: navigationState.tab === 'ai' && (!compactCanvas || expanded),
      reviewOpen: navigationState.tab !== 'ai' && expanded,
    });
  }

  function maxChatWidth() {
    return Math.max(minChatWidth, Math.floor(workspace.clientWidth * 0.55));
  }

  function setChatWidth(value) {
    const maximum = maxChatWidth();
    const width = Math.min(maximum, Math.max(minChatWidth, Math.round(value)));
    workspace.style.setProperty('--tablet-chat-width', width + 'px');
    chatResize.setAttribute('aria-valuemin', String(minChatWidth));
    chatResize.setAttribute('aria-valuemax', String(maximum));
    chatResize.setAttribute('aria-valuenow', String(width));
    chatResize.setAttribute('aria-valuetext', width + '픽셀');
    ui['chat-resize-preview'].textContent = width + ' px';
    return width;
  }

  function saveChatWidth(width) {
    preferredChatWidth = setChatWidth(width);
    try { localStorage.setItem(chatWidthKey, String(preferredChatWidth)); } catch { /* this session keeps the size */ }
  }

  function updatePanelHeading() {
    const frame = navigationState.frames.get(policyTarget());
    const conversation = navigationState.tab === 'ai' && !policyState.reviewFrame;
    ui.inspector.toggleAttribute('data-conversation', conversation);
    const closeLabel = conversation ? '채팅 닫기' : '화면 검토 닫기';
    navigationView.set({ closeLabel });
    ui['screen-title'].textContent = navigationState.tab === 'ai' ? (editState.screenEditing ? '시안 대화' : policyState.reviewFrame ? '정책 검토' : 'AI 정책 대화')
      : frame?.title ?? '선택한 화면';
    ui['screen-type'].textContent = frame ? frame.surface + ' · ' + frame.device : '';
    ui['screen-type'].hidden = navigationState.tab === 'ai' || !frame;
  }

  function openTab(next, reveal = true) {
    if (navigationState.tab === 'ai' && next !== 'ai') conversationsCommands.saveHistoryPosition();
    if (next !== 'ai' && editState.screenEditing) areaCommands.exitScreenEdit(true, false);
    const openingConversation = next === 'ai' && navigationState.tab !== 'ai';
    if (navigationState.tab !== next && next === 'screen') testsCommands.refreshProductTestOverview();
    navigationState.tab = next;
    if (conversationLibrary) ui['conversation-library-return-chat'].hidden = next === 'ai';
    if (openingConversation) {
      navigationState.target ??= navigationState.selected;
      composerCommands.loadComposer();
    }
    workspace.toggleAttribute('data-policy-work', Boolean(navigationState.selected));
    navigationView.set({ tab: next });
    updatePanelHeading();
    for (const candidate of panels) ui['panel-' + candidate].hidden = candidate !== next;
    if (reveal) setProperties(true);
    else updatePanelControls();
    shellCommands.renderWork();
    if (next === 'ai') {
      conversationsCommands.renderHistory();
      conversationsCommands.restoreHistoryPosition();
    }
  }

  function select(id) {
    if (!navigationState.frames.has(id) || id === navigationState.selected) return;
    navigationState.selected = id;
    editState.areaPicking = false;
    bridgeState.pendingBridgeReview = undefined;
    if (!conversationLibrary) {
      const libraryUrl = projectUrl('/conversations?' + new URLSearchParams({ screen: id }));
      ui['conversation-library-full'].href = libraryUrl;
    }
    editState.selectedArea = undefined;
    editState.areaComposerOpen = false;
    previewState.pmSession = undefined;
    ui['pm-source-details'].open = false;
    policyState.policyId = undefined;
    policyState.candidateId = undefined;
    ui['policy-search'].value = '';
    ui['policy-discovery'].open = false;
    ui['screen-details'].open = false;
    for (const panel of ['screen', 'policy', 'prototype']) ui['panel-' + panel].firstElementChild.scrollTop = 0;
    workspace.setAttribute('data-policy-work', '');
    if (navigationState.lastScreenKey) {
      try { localStorage.setItem(navigationState.lastScreenKey, id); } catch { /* project stays usable without storage */ }
    }
    if (!navigationState.target) composerCommands.loadComposer();
    areaCommands.restoreScreenEdit(id);
    shellCommands.renderFrame();
    if (workspaceState.pmReview?.frameId === navigationState.selected && document.body.hasAttribute('data-compact')) {
      setProperties(true);
      requestAnimationFrame(() => { if (navigationState.selected === id) boardAction('workspace:focus'); });
    }
    openBridgeFrame();
  }

  function openBridgeFrame() {
    if (!boardTransport.isVisible() || !navigationState.selected) return;
    if (navigationState.frames.get(navigationState.selected)?.html) {
      const id = navigationState.selected;
      const draft = areaCommands.restoreScreenEdit(id);
      if (draft) boardAction('workspace:store-area-draft', { frameId: id, draft });
      boardAction('workspace:html-open', { id });
    } else if (navigationState.selected === workspaceState.areaInspectionFrame) {
      boardAction('workspace:pm-open', { id: navigationState.selected, mode: 'inspect' });
    }
  }

  function compact(value) {
    document.body.toggleAttribute('data-compact', Boolean(value));
    if (!value) setProperties(false);
    else updatePanelControls();
  }

  function closeTopMenus() {
    document.querySelectorAll('.top-menu-panel:popover-open').forEach(panel => panel.hidePopover());
  }

  function setZoom(zoom) {
    navigationView.set({ zoom });
  }

  function setChatControl({ reviewing, editing, disabled }) {
    const chatLabel = reviewing ? '정책 검토' : 'AI 대화';
    navigationView.set({ chatLabel, chatTabLabel: editing ? '시안 대화' : chatLabel, chatDisabled: disabled });
  }

  const boardMessages = {
    'board:compact'(item) { compact(item.compact); },
    'board:zoom'(item) { setZoom(item.value); },
    'board:selected'(item) { select(item.id); },
    'board:screens'(item) {
      navigationView.set({ screensOpen: Boolean(item.open) });
      if (!item.open && item.restoreFocus) navigationView.focus('screens');
    },
  };

  function mount() {
    navigationView = mountCanvasNavigation({
      view: ui['navigation-view-slot'], arrange: ui['navigation-arrange-slot'],
      work: ui['navigation-work-slot'], close: ui['navigation-close-slot'], tabs: ui['navigation-tabs-slot'],
    }, {
      screens: () => boardAction('workspace:screens'),
      zoom: increment => boardAction('workspace:zoom', { increment }),
      arrange: () => boardAction('workspace:auto-arrange'),
      fit: target => boardAction(target === 'all' ? 'workspace:all' : 'workspace:focus'),
      chat: () => {
        if (!navigationView.isChatOpen()) return composerCommands.openDialogue();
        if (document.body.hasAttribute('data-compact')) setProperties(false);
        else openTab('screen', false);
      },
      review: () => {
        if (navigationState.tab === 'ai') openTab('screen');
        else setProperties(!workspace.hasAttribute('data-properties'));
        if (workspace.hasAttribute('data-properties')) ui['screen-title'].focus({ preventScroll: true });
      },
      close: () => {
        setProperties(false);
        navigationView.focus(navigationState.tab === 'ai' ? 'chat' : 'review');
      },
      tab: panel => panel === 'ai' ? composerCommands.openDialogue() : openTab(panel),
    });
    for (const tab of ui['navigation-tabs-slot'].querySelectorAll('button')) ui[tab.id] = tab;

    try { preferredChatWidth = Number(localStorage.getItem(chatWidthKey)) || minChatWidth; }
    catch { /* the initial width still applies */ }

    setChatWidth(preferredChatWidth);

    new ResizeObserver(() => setChatWidth(chatDrag?.width ?? preferredChatWidth)).observe(workspace);

    chatResize.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0) return;
      chatDrag = { id: event.pointerId, x: event.clientX, startWidth: ui.inspector.getBoundingClientRect().width,
        position: conversationsCommands.captureChatScroll() };
      chatResize.setPointerCapture(event.pointerId);
      workspace.setAttribute('data-chat-resizing', '');
    });

    chatResize.addEventListener('pointermove', event => {
      if (event.pointerId !== chatDrag?.id) return;
      chatDrag.width = setChatWidth(chatDrag.startWidth + chatDrag.x - event.clientX);
      conversationsCommands.restoreChatScroll(chatDrag.position);
    });

    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      chatResize.addEventListener(type, event => {
        if (event.pointerId !== chatDrag?.id) return;
        const { width, position } = chatDrag;
        chatDrag = undefined;
        workspace.removeAttribute('data-chat-resizing');
        if (type === 'pointerup' && width !== undefined) saveChatWidth(width);
        else setChatWidth(preferredChatWidth);
        conversationsCommands.restoreChatScroll(position);
      });
    }

    chatResize.addEventListener('keydown', event => {
      const current = Number(chatResize.getAttribute('aria-valuenow'));
      const width = { ArrowLeft: current + 24, ArrowRight: current - 24, Home: minChatWidth, End: maxChatWidth() }[event.key];
      if (typeof width !== 'number') return;
      event.preventDefault();
      const position = conversationsCommands.captureChatScroll();
      saveChatWidth(width);
      conversationsCommands.restoreChatScroll(position);
    });

    board.addEventListener('load', () => boardAction('workspace:ping'));

    for (const panel of document.querySelectorAll('.top-menu-panel[popover]')) {
      const trigger = document.querySelector('[popovertarget="' + panel.id + '"]');
      panel.addEventListener('toggle', event => {
        if (event.newState !== 'open') return;
        const gap = 8, edge = 8, box = trigger.getBoundingClientRect();
        const width = Math.min(panel.offsetWidth, innerWidth - edge * 2);
        const below = innerHeight - box.bottom - gap - edge;
        const above = box.top - gap - edge;
        const openAbove = below < Math.min(panel.scrollHeight, 220) && above > below;
        panel.style.maxHeight = Math.max(0, openAbove ? above : below) + 'px';
        panel.style.top = Math.round(openAbove ? box.top - gap - panel.offsetHeight : box.bottom + gap) + 'px';
        const start = panel.id === 'fit-menu' ? box.left : box.right - width;
        panel.style.left = Math.round(Math.max(edge, Math.min(start, innerWidth - width - edge))) + 'px';
        [...panel.querySelectorAll('a[href], button')].find(item => !item.disabled && item.checkVisibility())?.focus({ preventScroll: true });
      });
      panel.addEventListener('click', event => {
        const item = event.target.closest('a[href], button');
        if (!item || item.disabled) return;
        panel.hidePopover();
        if (item.matches('button')) trigger.focus({ preventScroll: true });
      }, true);
      panel.addEventListener('keydown', event => {
        if (event.key !== 'Tab') return;
        const items = [...panel.querySelectorAll('a[href], button')].filter(item => !item.disabled && item.checkVisibility());
        const edgeItem = event.shiftKey ? items[0] : items.at(-1);
        if (document.activeElement === edgeItem) { event.preventDefault(); panel.hidePopover(); trigger.focus(); }
      });
    }

    addEventListener('resize', closeTopMenus);

    addEventListener('blur', () => {
      requestAnimationFrame(() => { if (document.activeElement === board) closeTopMenus(); });
    });
  }

  return {
    boardMessages,
    compact,
    mount,
    openBridgeFrame,
    openTab,
    select,
    setChatControl,
    setProperties,
    setAvailability: availability => navigationView.set(availability),
    setScreenTabLabel: screenTabLabel => navigationView.set({ screenTabLabel }),
    setReviewDisabled: reviewDisabled => navigationView.set({ reviewDisabled }),
    setZoom,
    updatePanelHeading,
  };
}
