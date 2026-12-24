(() => {
  type Point = { x: number; y: number };
  type AreaPoint = Point & { region?: { top: number; bottom: number } };
  type Edges = { left: number; top: number; right: number; bottom: number };
  type PolicyScenario = { id: string; title: string; frameId: string };
  type PolicyRule = { id: string; title: string; markdown: string; status: string; source: string; scenarios: PolicyScenario[] };
  type CatalogFrame = {
    id: string; title: string; surface: string; device: string; policyIds: string[];
    capture?: boolean; image?: unknown; imageUrl?: string; html?: boolean; sources?: unknown[];
    width: number; height: number; gap?: string;
  };
  type Screen = Omit<CatalogFrame, 'image' | 'imageUrl'>;
  type Catalog = { frames: CatalogFrame[]; policies: PolicyRule[]; proposals?: unknown };
  type CanvasFile = { id: string; name: string; preview?: string; pages?: number; x: number; y: number };
  type ArrangementState = {
    frames: Record<string, Point>;
    files: Record<string, Point>;
    gridOffsets: Record<string, Point>;
    labels: (Point & { text: string })[];
  };
  type ScreenGroup = { anchor: string; members: string[] };
  type ScreenPlacement = { target: HTMLElement; group: ScreenGroup };
  type FrameCommand = import('../../../../packages/contracts/dist/frame-messages.mjs').FrameCommand;
  type ScreenFrameMessage = import('../../../../packages/contracts/dist/frame-messages.mjs').ScreenFrameMessage;
  type FrameMessage = import('../../../../packages/contracts/dist/frame-messages.mjs').MessagePayloadOnWire<ScreenFrameMessage>;
  type PausedDraft = import('../../../../packages/contracts/dist/frame-messages.mjs').FrameDraft;
  type FrameAnchor = import('../../../../packages/contracts/dist/frame-messages.mjs').FrameAnchor;
  type ReviewImport = Omit<Extract<FrameCommand, { type: 'policy-canvas:review-import' }>, 'type'>;
  type Preview = {
    frameId: string; frame: HTMLIFrameElement; node: HTMLElement; image: HTMLElement | null; hit: HTMLElement;
    controls: HTMLElement; status: HTMLElement; draftConversation: HTMLButtonElement;
    loaded?: boolean; editOpen?: Extract<FrameCommand, { type: 'policy-canvas:live-edit-open' }>; editing?: boolean; liveEditing?: boolean;
    designView?: boolean; designConversation?: string; designRevision?: string; pmMode?: string;
    htmlMode?: 'view' | 'inspect'; token?: string; restoredDraft?: string;
    returnToInspect?: boolean; returnToHtml?: string; areaPoint?: AreaPoint; reviewImport?: ReviewImport;
  };
  type Marquee = { pointer: number; start: Point; add: boolean; moved: boolean };
  type DragItem = {
    id: string; kind: 'file' | 'arranged' | 'gridOffset' | 'legacy';
    target: HTMLElement; origin: Point;
  };
  type CardDrag = {
    items: DragItem[]; singleScreen?: string; toggleOnClick?: string;
    pointer: number; start: Point; moved: boolean;
  };
  type HostAction = {
    type?: string; files?: unknown; x?: unknown; y?: unknown; id: string; keepBatch?: unknown; enabled?: unknown;
    increment: number; scenario: string; designRevision: string; conversation?: string; mode: string; inspect?: unknown;
    reviewImportId?: number; anchor?: FrameAnchor; version?: unknown; spacing?: string | null; run: Run; sample: string;
    frameId: string; draft?: PausedDraft; selector?: string; status?: string; applied?: PausedDraft['applied']; patch?: PausedDraft['patch'];
    resizable?: boolean; reorderable?: boolean; measurement?: number; verify?: number; comparePrevious?: boolean;
    tags: Record<string, string>; target?: string; references: Iterable<string>;
    preselected?: string; resume?: PausedDraft;
  };
  type Run = { frameId: string; token: string; frame: string };

  const byId = (id: string) => document.getElementById(id);
  const finite = (value: unknown): value is number => Number.isFinite(value);
  // Pointer and click listeners on page elements always receive element targets.
  const targetElement = (event: Event) => event.target as Element;
  const maybeViewport = byId('policy-canvas-viewport');
  const maybeWorld = byId('canvas-world');
  const maybeLayout = maybeViewport?.closest<HTMLElement>('.canvas-layout');
  if (!maybeViewport || !maybeWorld || !maybeLayout) return;
  const viewport = maybeViewport;
  const layout = maybeLayout;
  const world = maybeWorld;
  const projectPath = location.pathname.slice(0, -'/canvas-board'.length);
  const catalog: Catalog = JSON.parse(byId('policy-canvas-data')!.textContent!);
  const deleted = new Set<string>(JSON.parse(byId('policy-canvas-deleted-screens')?.textContent ?? '[]'));
  const sourceFrames = catalog.frames;
  catalog.frames = sourceFrames.filter(frame => !deleted.has(frame.id));
  for (const node of world.querySelectorAll<HTMLElement>('.canvas-artboard')) {
    if (!deleted.has(node.dataset.frameId!)) continue;
    const pair = node.closest('.screen-pair');
    node.remove();
    if (pair && !pair.querySelector('.canvas-artboard')) pair.remove();
  }
  for (const row of byId('canvas-screens')?.querySelectorAll<HTMLElement>('[data-choice-key]') ?? []) {
    if (deleted.has(row.dataset.choiceKey!)) row.remove();
  }
  const created: Screen[] = JSON.parse(byId('policy-canvas-created-screens')?.textContent ?? '[]');
  for (const item of created) {
    const pair = document.createElement('div');
    pair.className = 'screen-pair';
    pair.innerHTML = '<article class="canvas-artboard" data-created><div class="artboard-text">' +
      '<strong class="canvas-frame-title"></strong><span>제품 화면 · 등록된 HTML</span><div class="inline-controls"></div></div>' +
      '<div class="artboard-preview"><div class="artboard-gap">등록된 HTML 화면</div><button type="button" class="frame-hit"></button></div></article>';
    (pair.firstElementChild as HTMLElement).dataset.frameId = item.id;
    pair.querySelector('.canvas-frame-title')!.textContent = item.title;
    pair.querySelector('.frame-hit')!.setAttribute('aria-label', item.title + ' 선택');
    world.append(pair);
    const row = document.createElement('div');
    row.dataset.choiceKey = item.id;
    row.innerHTML = '<button type="button" class="choice-list-button"><strong></strong><span>제품 화면</span></button>';
    row.querySelector('strong')!.textContent = item.title;
    byId('canvas-screens')!.append(row);
  }
  const policies = new Map(catalog.policies.map(policy => [policy.id, policy] as const));
  const imageUrls = new Map(catalog.frames.map(frame => [frame.id, frame.imageUrl?.startsWith('/agent-screens/') ? projectPath + frame.imageUrl : frame.imageUrl] as const));
  const frames = new Map<string, Screen>(catalog.frames.map(({ image, imageUrl, ...screen }) => [screen.id, screen] as const));
  const nodes = new Map([...world.querySelectorAll<HTMLElement>('.canvas-artboard')].map(node => [node.dataset.frameId!, node] as const));
  const fileNodes = new Map<string, HTMLElement>();
  const pairFor = (node: HTMLElement) => node.parentElement!;
  const screenGroups = new Map<HTMLElement, ScreenGroup>();
  const screenPlacements = new Map<string, ScreenPlacement>();
  for (const [id, node] of nodes) {
    const pair = pairFor(node);
    const wrapper = pair === world ? node : pair;
    let group = screenGroups.get(wrapper);
    if (!group) {
      group = { anchor: id, members: [] };
      screenGroups.set(wrapper, group);
    }
    group.members.push(id);
    screenPlacements.set(id, { target: group.anchor === id ? wrapper : node, group });
  }
  const scope = projectPath === '/p/unad-agent' ? '' : projectPath;
  const arrangementKey = 'policy-canvas.arrangement.' + (scope ? scope + '.' : '') + sourceFrames.filter(frame => !frame.capture).map(frame => frame.id).join('.');
  for (const item of created) frames.set(item.id, { ...item, gap: '등록된 HTML 화면' });
  let positions: Record<string, Point> = {};
  try {
    const saved = JSON.parse(localStorage.getItem(arrangementKey) || '{}');
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) positions = saved;
  } catch { /* use the original grid */ }
  for (const [id, node] of nodes) {
    const screen = frames.get(id);
    if (screen?.html && screen.sources?.length) {
      const paths = [...node.querySelectorAll<HTMLElement>('.artboard-text > span')].find(row => row.textContent!.startsWith('출처 '));
      if (paths) paths.hidden = true;
    }
    const position = positions[id];
    if (position && Number.isFinite(position.x) && Number.isFinite(position.y)) {
      pairFor(node).style.translate = position.x + 'px ' + position.y + 'px';
    }
  }
  const compact = parent.matchMedia('(max-width: 1024px), (pointer: coarse) and (max-width: 1440px)');
  const portrait = parent.matchMedia('(orientation: portrait)');
  const notify = (type: string, detail: Record<string, unknown> = {}) => parent.postMessage({ type, ...detail }, location.origin);
  const legacyInspector = byId('policy-inspector')!;
  const zoom = document.querySelector<HTMLOutputElement>('.canvas-tools output')!;
  const hostControls = parent !== window && new URLSearchParams(location.search).get('controls') === 'host';
  if (hostControls) {
    zoom.closest<HTMLElement>('.canvas-tools')!.hidden = true;
  }
  const makeButton = (label: string, onClick: (event: MouseEvent) => void) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', onClick);
    return button;
  };
  function placeFiles(files: unknown[], clientX: number, clientY: number) {
    if (!files.length) return;
    const bounds = world.getBoundingClientRect();
    const scale = parseFloat(viewport.style.getPropertyValue('--camera-zoom')) || 1;
    notify('board:files-dropped', { files, x: (clientX - bounds.left) / scale, y: (clientY - bounds.top) / scale });
  }

  viewport.addEventListener('dragover', event => {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    viewport.setAttribute('data-file-drop', '');
  });
  viewport.addEventListener('dragleave', event => {
    if (!event.relatedTarget || !viewport.contains(event.relatedTarget as Node)) viewport.removeAttribute('data-file-drop');
  });
  viewport.addEventListener('drop', event => {
    viewport.removeAttribute('data-file-drop');
    if (!event.dataTransfer?.files.length) return;
    event.preventDefault();
    placeFiles(Array.from(event.dataTransfer.files), event.clientX, event.clientY);
  });

  function fileDraftButton(fileId: string, label: string, purpose: string) {
    const inside = (box: DOMRect, event: MouseEvent) => event.clientX >= box.left && event.clientX <= box.right &&
      event.clientY >= box.top && event.clientY <= box.bottom;
    let pressedBounds: DOMRect | undefined;
    const button = makeButton(label, event => {
      const start = pressedBounds;
      pressedBounds = undefined;
      if (event.detail && start && !inside(start, event) && !inside(button.getBoundingClientRect(), event)) return;
      notify('board:draft-from-file', { id: fileId, purpose });
    });
    button.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0) return;
      pressedBounds = button.getBoundingClientRect();
      // The canvas camera may move the card before the pointer is released.
      button.setPointerCapture(event.pointerId);
    });
    button.addEventListener('pointercancel', () => { pressedBounds = undefined; });
    return button;
  }

  const relations: ArrangementInput['relations'] = JSON.parse(byId('policy-canvas-relations')?.textContent ?? '{}');
  const layoutKey = 'policy-canvas.layout.v1.' + projectPath;
  const validPoint = <T extends Partial<Point>>(point: T | null | undefined): point is T & Point => Number.isFinite(point?.x) && Number.isFinite(point?.y);
  const readPositions = (saved?: Record<string, Partial<Point>> | null): Record<string, Point> => Object.assign(Object.create(null),
    Object.fromEntries(Object.entries(saved ?? {}).filter(([, point]) => validPoint(point))));
  let arranged: ArrangementState = { frames: readPositions(), files: readPositions(), gridOffsets: readPositions(), labels: [] };
  try {
    const saved = JSON.parse(localStorage.getItem(layoutKey) || 'null');
    if (saved) arranged = {
      frames: readPositions(saved.frames),
      files: readPositions(saved.files),
      gridOffsets: readPositions(saved.gridOffsets),
      labels: Array.isArray(saved.labels) ? saved.labels.filter((item: Partial<Point> & { text?: unknown }): item is Point & { text: string } => validPoint(item) && typeof item.text === 'string') : [],
    };
  } catch { /* no saved arrangement */ }
  const cameraScale = () => parseFloat(viewport.style.getPropertyValue('--camera-zoom')) || 1;
  function prepareScreen(id: string, node: HTMLElement) {
    const { target } = screenPlacements.get(id)!;
    target.dataset.arrangedCard = '';
    target.style.translate = '';
    node.style.translate = '';
    node.dataset.arrangedScreen = '';
  }

  function positionCard(node: HTMLElement, { x, y }: Point) {
    node.style.left = x + 'px';
    node.style.top = y + 'px';
  }

  function positionScreen(id: string) {
    const { target, group } = screenPlacements.get(id)!;
    const point = arranged.frames[id]!;
    // The first screen takes its wrapper and sibling controls with it. Any other
    // artboard in that wrapper uses a position relative to the first screen's card.
    const anchor = group.anchor === id ? undefined : arranged.frames[group.anchor];
    positionCard(target, anchor ? { x: point.x - anchor.x, y: point.y - anchor.y } : point);
  }

  function translateCard(node: HTMLElement, { x, y }: Point) {
    node.style.translate = x + 'px ' + y + 'px';
  }

  function placeArranged() {
    for (const [id, node] of nodes) {
      if (arranged.frames[id]) {
        prepareScreen(id, node);
        positionScreen(id);
      } else if (arranged.gridOffsets[id]) {
        translateCard(node, arranged.gridOffsets[id]);
      }
    }
    for (const [id, card] of fileNodes) {
      const point = arranged.files[id];
      if (point) positionCard(card, point);
    }
    for (const label of world.querySelectorAll('[data-arrange-label]')) label.remove();
    for (const item of arranged.labels) {
      const label = document.createElement('div');
      label.className = 'canvas-arrange-label';
      label.dataset.arrangeLabel = '';
      label.textContent = item.text;
      positionCard(label, item);
      world.append(label);
    }
    world.toggleAttribute('data-arranged', Boolean(Object.keys(arranged.frames).length || Object.keys(arranged.files).length));
  }

  function saveArrangement() {
    try { localStorage.setItem(layoutKey, JSON.stringify(arranged)); } catch { /* keep this session's layout */ }
  }

  function autoArrange() {
    // Caption text grows as the camera zooms out, so measure at the smallest zoom (largest boxes) in world units.
    const original = viewport.style.getPropertyValue('--camera-zoom');
    viewport.style.setProperty('--camera-zoom', '.03');
    world.dataset.arrangeMeasuring = '';
    for (const [id, node] of nodes) {
      prepareScreen(id, node);
      const media = node.querySelector<HTMLElement>('.artboard-preview');
      const screen = frames.get(id);
      if (media && screen?.html) {
        media.style.setProperty('--arrange-preview-width', screen.width + 'px');
        media.style.setProperty('--arrange-preview-height', screen.height + 'px');
      }
    }
    const sized = (element: HTMLElement) => ({ width: element.offsetWidth, height: element.offsetHeight });
    const screens = [...screenPlacements].map(([id, { target }]) => ({ id, ...sized(target) }));
    const files = [...fileNodes].map(([id, card]) => ({ id, ...sized(card) }));
    delete world.dataset.arrangeMeasuring;
    viewport.style.setProperty('--camera-zoom', original);
    arranged = { ...globalThis.policyCanvasArrange.planArrangement({ screens, files, relations }), gridOffsets: readPositions() };
    placeArranged();
    saveArrangement();
    overviewMode();
  }

  function showFiles(files: CanvasFile[]) {
    for (const file of files) {
      if (fileNodes.has(file.id)) continue;
      const card = document.createElement('article');
      card.className = 'canvas-file';
      card.dataset.canvasFileId = file.id;
      positionCard(card, arranged.files[file.id] ?? file);
      const heading = document.createElement('strong');
      heading.className = 'canvas-file-title';
      heading.textContent = file.name;
      heading.title = file.name;
      const view: HTMLIFrameElement | HTMLImageElement = file.preview === 'html' ? document.createElement('iframe') : document.createElement('img');
      view.className = 'canvas-file-preview';
      if (view instanceof HTMLIFrameElement) {
        view.title = file.name + ' 미리보기';
        view.setAttribute('sandbox', '');
      } else view.alt = file.name + ' 미리보기';
      const base = projectPath + '/canvas-files/' + file.id;
      const actions = document.createElement('div');
      actions.className = 'canvas-file-actions';
      const open = document.createElement('a');
      open.textContent = '크게 보기';
      open.href = base;
      open.target = '_blank';
      open.rel = 'noopener noreferrer';
      if (file.preview === 'pages' && file.pages && file.pages > 1) {
        const pagination = document.createElement('div');
        pagination.className = 'canvas-file-pages';
        const count = document.createElement('output');
        count.setAttribute('aria-label', '현재 페이지');
        let page = 1;
        const previous = makeButton('이전', () => goTo(page - 1));
        const next = makeButton('다음', () => goTo(page + 1));
        function goTo(target: number) {
          page = target;
          count.textContent = page + ' / ' + file.pages;
          previous.disabled = page === 1;
          next.disabled = page === file.pages;
          view.src = base + '?page=' + page;
          open.href = view.src;
        }
        pagination.append(previous, count, next);
        actions.append(pagination);
        goTo(1);
      } else view.src = base;
      actions.append(open, fileDraftButton(file.id, '새 화면 만들기', 'screen'), fileDraftButton(file.id, '새 정책 만들기', 'policy'));
      card.append(heading, view, actions);
      world.append(card);
      fileNodes.set(file.id, card);
    }
  }
  showFiles(JSON.parse(byId('policy-canvas-files')?.textContent ?? '[]'));
  placeArranged();
  const requestedScreen = new URLSearchParams(location.search).get('screen');
  const firstCapture = Array.isArray(catalog.proposals) ? catalog.frames.find(frame => frame.capture)?.id : undefined;
  // An empty catalog leaves this undefined at runtime, as before.
  let selected: string = requestedScreen && frames.has(requestedScreen) ? requestedScreen :
    frames.has('agent-pc-chat') ? 'agent-pc-chat' : firstCapture ?? frames.keys().next().value!;
  let overview = !compact.matches;
  let focusRequest = 0;
  let preview: Preview | undefined;
  let activeExample: string | undefined;
  let draftTags: Record<string, string> = {};
  let workTarget: string | undefined;
  let references = new Set<string>();
  let batch = new Set<string>();
  let marqueeMode = false;
  let marquee: Marquee | undefined;
  let marqueeClick: number | undefined;
  const selectionSurface = document.createElement('div');
  selectionSurface.className = 'canvas-batch-surface';
  selectionSurface.hidden = true;
  selectionSurface.setAttribute('aria-hidden', 'true');
  const selectionBox = document.createElement('div');
  selectionBox.className = 'canvas-marquee';
  selectionBox.hidden = true;
  selectionBox.setAttribute('aria-hidden', 'true');
  viewport.append(selectionSurface, selectionBox);
  let firstVisible = false;
  const unloaded = new Set([...nodes.values()].filter(node => imageUrls.get(node.dataset.frameId!)));
  let updateImagesPending = false;

  function showImage(node: HTMLElement | undefined) {
    if (!node || !unloaded.delete(node)) return;
    const image = node.querySelector('img')!;
    image.decoding = 'async';
    image.src = imageUrls.get(node.dataset.frameId!)!;
  }

  function updateImages() {
    if (updateImagesPending || !firstVisible || !unloaded.size) return;
    updateImagesPending = true;
    requestAnimationFrame(() => {
      updateImagesPending = false;
      const bounds = viewport.getBoundingClientRect();
      const margin = 100;
      for (const node of unloaded) {
        const box = node.getBoundingClientRect();
        if (box.left < bounds.right + margin && box.right > bounds.left - margin &&
            box.top < bounds.bottom + margin && box.bottom > bounds.top - margin) showImage(node);
      }
    });
  }

  async function showFirstFrame(id: string) {
    const node = nodes.get(id);
    const image = node?.querySelector('img');
    if (!image) {
      if (id === selected && node && frames.get(id)?.gap && !firstVisible) {
        firstVisible = true;
        notify('board:visible', { id });
      }
      return;
    }
    showImage(node);
    try {
      await image.decode();
      if (id !== selected || firstVisible) return;
      const view = viewport.getBoundingClientRect();
      const box = image.getBoundingClientRect();
      if (box.right <= view.left || box.left >= view.right || box.top >= view.bottom || box.bottom <= view.top) {
        focus(id, true);
        return;
      }
      firstVisible = true;
      notify('board:visible', { id });
      updateImages();
    } catch {
      if (id === selected) notify('board:image-error', { id });
    }
  }

  const navigationHeading = byId('screens-heading')!;
  navigationHeading.textContent = '화면 목록';
  navigationHeading.tabIndex = -1;
  const navigationPane = byId('canvas-navigation')!;
  navigationPane.setAttribute('aria-labelledby', navigationHeading.id);
  const closeNavigation = makeButton('닫기', () => setNavigation(false, true));
  closeNavigation.setAttribute('aria-label', '화면 목록 닫기');
  navigationHeading.parentElement!.append(closeNavigation);
  const navigation = byId('canvas-screens')!;
  const filters = document.createElement('div');
  filters.className = 'screen-filters';
  const search = document.createElement('input');
  search.type = 'search';
  search.placeholder = '화면 검색';
  search.setAttribute('aria-label', '화면 검색');
  const group = document.createElement('select');
  group.setAttribute('aria-label', '화면 분류');
  group.append(new Option('모든 분류', ''));
  for (const name of new Set([...frames.values()].map(frame => frame.surface))) group.append(new Option(name, name));
  const filterLabel = document.createElement('label');
  const missing = document.createElement('input');
  missing.type = 'checkbox';
  filterLabel.append(missing, ' 정책 미연결');
  const results = document.createElement('p');
  results.setAttribute('role', 'status');
  filters.append(search, group, filterLabel, results);
  navigation.before(filters);
  search.addEventListener('input', refreshSelection);
  group.addEventListener('change', refreshSelection);
  missing.addEventListener('change', refreshSelection);

  const stage = viewport.parentElement!;
  const tablet = document.createElement('div');
  tablet.className = 'tablet-tools';
  tablet.setAttribute('role', 'group');
  tablet.setAttribute('aria-label', '태블릿 화면 이동');
  const name = document.createElement('span');
  name.setAttribute('aria-live', 'polite');
  const move = (step: number) => {
    const ids = [...frames.keys()];
    const target = ids[ids.indexOf(selected) + step];
    if (target) select(target, true);
  };
  const previous = makeButton('이전', () => move(-1));
  previous.setAttribute('aria-label', '이전 화면');
  const next = makeButton('다음', () => move(1));
  next.setAttribute('aria-label', '다음 화면');
  tablet.append(name, previous, next);
  stage.append(tablet);

  function wheel(values: WheelEventInit) {
    viewport.dispatchEvent(new WheelEvent('wheel', { cancelable: true, ...values }));
  }

  function zoomFromPointer(deltaY: number, clientX: number, clientY: number) {
    focusRequest++;
    wheel({ ctrlKey: true, deltaY, clientX, clientY });
  }

  function panBy(dx: number, dy: number) {
    focusRequest++;
    wheel({ deltaX: -dx, deltaY: -dy });
  }

  let touchPan: { id: number; x: number; y: number; started?: boolean } | undefined;
  viewport.addEventListener('touchstart', event => {
    if (marqueeMode) return;
    const touch = event.touches[0];
    touchPan = event.touches.length === 1 && touch ? { id: touch.identifier, x: touch.screenX, y: touch.screenY } : undefined;
  }, { passive: true });
  viewport.addEventListener('touchmove', event => {
    const touch = event.touches[0];
    if (!touchPan || event.touches.length !== 1 || !touch || touch.identifier !== touchPan.id) return;
    const dx = touch.screenX - touchPan.x;
    const dy = touch.screenY - touchPan.y;
    if (!touchPan.started && Math.hypot(dx, dy) < 6) return;
    touchPan.started = true;
    event.preventDefault();
    touchPan.x = touch.screenX;
    touchPan.y = touch.screenY;
    panBy(dx, dy);
  }, { passive: false });
  for (const type of ['touchend', 'touchcancel']) {
    viewport.addEventListener(type, () => { touchPan = undefined; }, { passive: true });
  }

  // Imported boards already accept Ctrl-wheel. Normalize the shortcut before
  // their camera handles it so existing build artifacts need no change.
  viewport.addEventListener('wheel', event => {
    if (!(event.ctrlKey || event.metaKey) || !event.deltaY) return;
    if (event.ctrlKey && !event.metaKey && event.deltaMode === 0) {
      if (event.isTrusted) focusRequest++;
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
    zoomFromPointer(event.deltaY * unit, event.clientX, event.clientY);
  }, { capture: true, passive: false });

  function boundsOf(boxes: Edges[]) {
    const left = Math.min(...boxes.map(box => box.left));
    const top = Math.min(...boxes.map(box => box.top));
    return { left, top, width: Math.max(...boxes.map(box => box.right)) - left,
      height: Math.max(...boxes.map(box => box.bottom)) - top };
  }

  function mountMinimap() {
    if (!nodes.size) return;
    const map = document.createElement('aside');
    map.className = 'canvas-minimap';
    map.setAttribute('aria-label', '캔버스 미니맵');
    map.innerHTML = '<strong>미니맵</strong><div class="canvas-minimap-plot"></div>';
    const plot = map.lastElementChild as HTMLElement;
    const marks = [...nodes].map(([id, node]) => {
      const mark = document.createElement('span');
      mark.className = 'canvas-minimap-frame';
      mark.dataset.frameId = id;
      plot.append(mark);
      return { mark, preview: node.querySelector<HTMLElement>('.artboard-preview') ?? node };
    });
    const visible = document.createElement('button');
    visible.type = 'button';
    visible.className = 'canvas-minimap-visible';
    visible.setAttribute('aria-label', '미니맵에서 캔버스 이동');
    plot.append(visible);
    stage.append(map);

    let projection: { scale: number; x: number; y: number } | undefined;
    let drag: { id: number; x: number; y: number } | undefined;

    function render() {
      const view = viewport.getBoundingClientRect();
      const width = plot.clientWidth;
      const height = plot.clientHeight;
      if (!view.width || !view.height || width <= 8 || height <= 8) return;
      const boxes = marks.map(({ preview }) => preview.getBoundingClientRect());
      const worldBox = world.getBoundingClientRect();
      // Keep the landmarks and scale fixed while the pointer moves the visible area.
      if (!drag) {
        const extent = boundsOf([...boxes, view]);
        const scale = Math.min((width - 8) / extent.width, (height - 8) / extent.height);
        projection = {
          scale,
          x: (width - extent.width * scale) / 2 + (worldBox.left - extent.left) * scale,
          y: (height - extent.height * scale) / 2 + (worldBox.top - extent.top) * scale,
        };
      }
      const { scale, x, y } = projection!;
      function place(mark: HTMLElement, box: DOMRect) {
        mark.style.left = x + (box.left - worldBox.left) * scale + 'px';
        mark.style.top = y + (box.top - worldBox.top) * scale + 'px';
        mark.style.width = box.width * scale + 'px';
        mark.style.height = box.height * scale + 'px';
      }
      marks.forEach(({ mark }, index) => place(mark, boxes[index]!));
      place(visible, view);
    }

    let pending = false;
    function update() {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        render();
      });
    }

    visible.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0 || drag) return;
      render();
      if (!projection) return;
      focusRequest++;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
      visible.setPointerCapture(event.pointerId);
      visible.toggleAttribute('data-dragging', true);
    });
    visible.addEventListener('pointermove', event => {
      if (drag?.id !== event.pointerId) return;
      const { x, y } = drag;
      drag.x = event.clientX;
      drag.y = event.clientY;
      wheel({ deltaX: (drag.x - x) / projection!.scale, deltaY: (drag.y - y) / projection!.scale });
    });
    function finishDrag(event: PointerEvent) {
      if (drag?.id !== event.pointerId) return;
      drag = undefined;
      visible.toggleAttribute('data-dragging', false);
      update();
    }
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) visible.addEventListener(name, finishDrag);

    const arrowMovement: Record<string, [number, number]> = { ArrowLeft: [-48, 0], ArrowRight: [48, 0], ArrowUp: [0, -48], ArrowDown: [0, 48] };
    visible.addEventListener('keydown', event => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const delta = Object.hasOwn(arrowMovement, event.key) ? arrowMovement[event.key] : undefined;
      if (!delta) return;
      event.preventDefault();
      focusRequest++;
      wheel({ deltaX: delta[0], deltaY: delta[1] });
    });

    const observer = new ResizeObserver(update);
    observer.observe(world);
    observer.observe(plot);
    for (const { preview } of marks) observer.observe(preview);
    return update;
  }

  const updateMinimap = mountMinimap();

  function fitFrames(targets: HTMLElement[], fullHeight: boolean) {
    if (!targets.length) return;
    const ticket = ++focusRequest;
    requestAnimationFrame(() => {
      if (ticket !== focusRequest) return;
      const view = viewport.getBoundingClientRect();
      const frame = boundsOf(targets.map(target => target.getBoundingClientRect()));
      if (!view.width || !view.height || !frame.width || !frame.height) return;
      const scale = parseFloat(viewport.style.getPropertyValue('--camera-zoom')) || 1;
      const height = Math.max(view.height * .65, view.height - (compact.matches ? 96 : 48));
      const only = targets.length === 1 ? targets[0] : undefined;
      const nativeWidth = only ? only.offsetWidth : frame.width / scale;
      const nativeHeight = only ? only.offsetHeight : frame.height / scale;
      const limit = fullHeight ? height / nativeHeight : 1;
      const nextZoom = Math.max(.03, Math.min(1, (view.width - 48) / nativeWidth, limit));
      wheel({
        ctrlKey: true, deltaY: -300 * Math.log(nextZoom / scale),
        clientX: view.left + view.width / 2, clientY: view.top + view.height / 2,
      });
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (ticket !== focusRequest) return;
        const currentView = viewport.getBoundingClientRect();
        let currentFrame = boundsOf(targets.map(target => target.getBoundingClientRect()));
        // The captions compensate for zoom, which can widen the grid after the initial measurement.
        const fitWidth = currentView.width - 48;
        const currentScale = cameraScale();
        if (targets.length > 1 && fitWidth > 0 && currentFrame.width > fitWidth && currentScale > .03) {
          const adjusted = Math.max(.03, currentScale * fitWidth / currentFrame.width);
          wheel({
            ctrlKey: true, deltaY: -300 * Math.log(adjusted / currentScale),
            clientX: currentView.left + currentView.width / 2, clientY: currentView.top + currentView.height / 2,
          });
          currentFrame = boundsOf(targets.map(target => target.getBoundingClientRect()));
        }
        const room = Math.max(currentView.height * .75, currentView.height - (compact.matches ? 68 : 0));
        const visible = Math.min(Math.max(room * .8, room - 48), currentFrame.height);
        wheel({
          deltaX: currentFrame.left + currentFrame.width / 2 - (currentView.left + currentView.width / 2),
          deltaY: currentFrame.top - (currentView.top + (room - visible) / 2),
        });
        requestAnimationFrame(() => { if (!firstVisible) void showFirstFrame(selected); });
      }));
    });
  }

  function focus(id: string, fullHeight = false) {
    const target = nodes.get(id);
    fitFrames(target ? [target] : [], fullHeight);
  }

  function overviewMode() {
    overview = true;
    const screens = [...nodes].map(([id, node]) => arranged.frames[id] ? screenPlacements.get(id)!.target : node);
    fitFrames([...screens, ...fileNodes.values()], true);
    refreshSelection();
  }

  function setNavigation(open: boolean, restoreFocus = false) {
    layout.toggleAttribute('data-screens-open', open);
    if (open) navigationHeading.focus({ preventScroll: true });
    notify('board:screens', { open, restoreFocus });
  }

  function statusFor(frame: Screen) {
    return draftTags[frame.id] || (frame.policyIds.length ? '정책 연결' : '정책 미연결');
  }

  function refreshSelection() {
    const ids = [...frames.keys()];
    const index = ids.indexOf(selected);
    name.textContent = overview ? '전체 화면' : frames.get(selected)?.title ?? '';
    previous.disabled = index <= 0;
    next.disabled = index >= ids.length - 1;
    for (const [id, node] of nodes) {
      node.toggleAttribute('data-workspace-selected', id === selected);
      node.toggleAttribute('data-workspace-target', id === workTarget);
      node.toggleAttribute('data-workspace-reference', references.has(id));
      node.toggleAttribute('data-batch-selected', batch.has(id));
      const hit = node.querySelector('.frame-hit');
      if (marqueeMode) hit?.setAttribute('aria-pressed', String(batch.has(id)));
      else hit?.removeAttribute('aria-pressed');
    }
    const query = search.value.trim().normalize('NFC').toLowerCase();
    let shown = 0;
    for (const row of navigation.querySelectorAll<HTMLElement>('[data-choice-key]')) {
      const key = row.dataset.choiceKey!;
      const frame = frames.get(key);
      if (!frame) continue;
      row.hidden = Boolean((group.value && frame.surface !== group.value) ||
        (query && ![frame.title, frame.surface, frame.device].some(value => value.normalize('NFC').toLowerCase().includes(query))) ||
        (missing.checked && (frame.policyIds.length || new Set<string | undefined>(['정책 연결', '정책 승인', '검수 통과']).has(draftTags[frame.id]))));
      if (!row.hidden) shown++;
      const active = key === selected;
      row.toggleAttribute('data-workspace-current', !marqueeMode && active);
      row.toggleAttribute('data-batch-selected', batch.has(key));
      row.querySelector('button')?.setAttribute('aria-pressed', String(marqueeMode ? batch.has(key) : active));
    }
    results.textContent = shown ? shown + '개 화면' : '조건에 맞는 화면이 없습니다.';
  }

  function select(id: string, fit = false, keepBatch = false) {
    if (!frames.has(id)) return;
    if (!keepBatch && (batch.size || marqueeMode)) changeBatch(new Set(), false);
    if ((preview?.editing || preview?.designView || preview?.pmMode || preview?.htmlMode) && preview.frameId !== id) closePreview({ switchingScreen: true });
    if (id !== selected && layout.hasAttribute('data-screens-open')) setNavigation(false);
    selected = id;
    overview = false;
    refreshSelection();
    notify('board:selected', { id });
    showImage(nodes.get(id));
    if (fit || !firstVisible) focus(id, true);
  }

  function endPreview() {
    if (!preview) return;
    if (preview.areaPoint) notify('board:area-closed', { frameId: preview.frameId });
    if (preview.htmlMode) notify('board:area-mode', { frameId: preview.frameId, open: false, active: false });
    preview.frame.remove();
    if (preview.image) preview.image.hidden = false;
    preview.hit.hidden = false;
    preview.controls.replaceChildren();
    delete preview.node.dataset.live;
    delete preview.node.dataset.htmlPreview;
    preview = undefined;
  }

  function closePreview({ switchingScreen = false }: { switchingScreen?: boolean } = {}) {
    if (!preview) return;
    const { designView, editing, pmMode, htmlMode, token, frameId, designRevision } = preview;
    endPreview();
    if (editing) notify('board:edit-closed', { frameId, designRevision, switchingScreen });
    else if (designView) notify('board:design');
    else if (pmMode) notify('board:pm-close', { frameId, mode: pmMode });
    else if (!htmlMode) notify('board:closed-run', { token });
  }

  function closePreviewFromControl() {
    if (preview?.liveEditing) {
      notify('board:edit-close-requested', { frameId: preview.frameId, designRevision: preview.designRevision });
      return;
    }
    const returnToInspect = preview?.returnToInspect;
    const returnToHtml = preview?.returnToHtml;
    const frameId = preview?.frameId;
    closePreview();
    if (frameId !== selected) return;
    if (returnToHtml) openHtmlScreen(frameId, returnToHtml === 'inspect');
    else if (returnToInspect) openPmPilot(frameId, 'inspect');
  }

  const pausedAreas = new Map<string, PausedDraft>();

  function updatePausedArea(frameId: string, draft: PausedDraft | undefined) {
    if (draft) pausedAreas.set(frameId, draft);
    else pausedAreas.delete(frameId);
    if (preview?.frameId === frameId) syncPausedArea(preview);
  }

  function syncPausedArea(current: Preview) {
    if (!current.loaded || !current.htmlMode || current.editing) return;
    const draft = pausedAreas.get(current.frameId);
    const restoreView = Boolean(draft && current.restoredDraft !== draft.component);
    if (restoreView) current.restoredDraft = draft?.component;
    current.frame.contentWindow!.postMessage({ type: 'policy-canvas:area-draft', draft, restoreView } satisfies FrameCommand, '*');
    renderPausedArea(current, draft);
  }

  function renderPausedArea(current: Preview, draft: PausedDraft | undefined) {
    current.status.textContent = current.htmlMode === 'inspect' && !hostControls ? '수정할 요소를 클릭하세요.'
      : draft?.patch ? '시안 미리보기 · 적용 전' : '등록된 HTML 화면';
    current.draftConversation.hidden = current.htmlMode !== 'view' || !draft?.conversation;
  }

  function mountPreview(frameId: string, src: string, title: string, closeLabel: string, initialStatus: string) {
    const node = nodes.get(frameId)!;
    closePreview();
    world.querySelector<HTMLElement>('.canvas-artboard[data-live] .inline-actions > button:last-child')?.click();
    const media = node.querySelector<HTMLElement>('.artboard-preview')!;
    const image = media.querySelector<HTMLElement>('img, .artboard-gap');
    const hit = media.querySelector<HTMLElement>('.frame-hit')!;
    const controls = node.querySelector<HTMLElement>('.inline-controls')!;
    const frame = document.createElement('iframe');
    const close = makeButton(closeLabel, closePreviewFromControl);
    const status = document.createElement('span');
    status.textContent = initialStatus;
    const draftConversation = makeButton('시안 대화 이어가기', () => {
      if (preview?.frame !== frame) return;
      const designRevision = preview.designView ? preview.designConversation : pausedAreas.get(frameId)?.conversation;
      if (designRevision) notify('board:open-draft-conversation', { frameId, designRevision });
    });
    draftConversation.hidden = true;
    controls.append(status, close, draftConversation);
    frame.className = 'inline-frame';
    const screen = frames.get(frameId)!;
    frame.title = screen.title + ' · ' + title;
    if (screen.html) {
      frame.width = String(screen.width);
      frame.height = String(screen.height);
    }
    frame.setAttribute('sandbox', 'allow-scripts allow-forms');
    frame.src = src;
    if (image) image.hidden = true;
    hit.hidden = true;
    node.dataset.live = 'true';
    media.append(frame);
    preview = { frameId, frame, node, image, hit, controls, status, draftConversation };
    frame.addEventListener('load', () => {
      if (preview?.frame !== frame) return;
      preview.loaded = true;
      if (!firstVisible && frames.get(frameId)?.html) {
        firstVisible = true;
        notify('board:visible', { id: frameId });
        updateImages();
      }
      if (preview.htmlMode) {
        frame.contentWindow!.postMessage({ type: 'policy-canvas:inspect-mode', active: preview.htmlMode === 'inspect' } satisfies FrameCommand, '*');
      }
      syncPausedArea(preview);
      if (preview.editOpen) {
        frame.contentWindow!.postMessage(preview.editOpen, '*');
        preview.editOpen = undefined;
      }
      selectImportedArea();
    });
    select(frameId, false, true);
    focus(frameId, true);
    return preview;
  }

  function startReview(run: Run | undefined, sample: string) {
    if (!run || !nodes.has(run.frameId) || !/^[a-f0-9]{48}$/.test(run.token) || run.frame !== projectPath + '/frame?run=' + run.token) return;
    const result = mountPreview(run.frameId, run.frame, '프로토타입 응답 확인', '실행 닫기',
      '확인용 문장 «' + sample + '»을 보내고 응답 완료를 누르세요.');
    result.token = run.token;
  }

  function startEdit({ frameId, designRevision, preselected, selector, resume }: Pick<HostAction, 'frameId' | 'designRevision' | 'preselected' | 'selector' | 'resume'>) {
    if (!nodes.has(frameId) || !/^[a-f0-9]{64}$/.test(designRevision)) return;
    if (resume && (preview?.frameId !== frameId || !preview.htmlMode)) openHtmlScreen(frameId, false);
    if (selector && preview?.frameId === frameId && preview.htmlMode) {
      preview.editing = preview.liveEditing = true;
      preview.frame.setAttribute('data-area-editing', '');
      preview.draftConversation.hidden = true;
      preview.designRevision = designRevision;
      preview.status.textContent = '선택한 영역을 준비하는 중…';
      preview.controls.querySelector('button')!.textContent = '수정 닫기';
      const open = { type: 'policy-canvas:live-edit-open', selector, component: preselected, resume } satisfies FrameCommand;
      if (preview.loaded) preview.frame.contentWindow!.postMessage(open, '*');
      else preview.editOpen = open;
      return;
    }
    const query = new URLSearchParams({ edit: frameId, design: designRevision });
    if (preselected) query.set('selected', preselected);
    const returnToInspect = preview?.pmMode === 'inspect' || preview?.returnToInspect;
    const returnToHtml = preview?.htmlMode || preview?.returnToHtml || (frames.get(frameId)?.html ? 'view' : undefined);
    const result = mountPreview(frameId, projectPath + '/frame?' + query,
      '편집 시안', '수정 닫기',
      '등록된 컴포넌트를 불러오는 중입니다.');
    result.editing = true;
    result.designRevision = designRevision;
    result.returnToInspect = returnToInspect;
    result.returnToHtml = returnToHtml;
  }

  function openHtmlScreen(frameId: string, inspect: boolean) {
    if (frameId !== selected || !nodes.has(frameId) || !frames.get(frameId)?.html) return;
    const mode = inspect ? 'inspect' : 'view';
    if (preview?.frameId === frameId && preview.htmlMode) {
      if (preview.htmlMode !== mode && !preview.editing) {
        if (!inspect && preview.areaPoint) {
          preview.areaPoint = undefined;
          notify('board:area-closed', { frameId });
        }
        preview.htmlMode = mode;
        preview.frame.toggleAttribute('data-area-inspect', inspect);
        notify('board:area-mode', { frameId, open: true, active: inspect });
        preview.frame.contentWindow!.postMessage({ type: 'policy-canvas:inspect-mode', active: inspect } satisfies FrameCommand, '*');
        syncPausedArea(preview);
      }
      return;
    }
    const query = new URLSearchParams({ html: frameId });
    if (inspect) query.set('inspect', '1');
    const result = mountPreview(frameId, projectPath + '/frame?' + query, 'HTML 화면', 'HTML 닫기',
      inspect && !hostControls ? '수정할 요소를 선택하세요.' : '등록된 HTML 화면');
    result.htmlMode = mode;
    result.frame.toggleAttribute('data-area-inspect', inspect);
    if (hostControls) result.node.dataset.htmlPreview = '';
    notify('board:area-mode', { frameId, open: true, active: inspect });
  }

  function selectImportedArea() {
    if (!preview?.loaded || !preview.reviewImport) return;
    preview.frame.contentWindow?.postMessage({ ...preview.reviewImport, type: 'policy-canvas:review-import' } satisfies FrameCommand, '*');
    preview.reviewImport = undefined;
  }

  function showDesign(frameId: string, designRevision: string, conversation: string | undefined) {
    if (!nodes.has(frameId) || !/^[a-f0-9]{64}$/.test(designRevision)) return;
    const query = new URLSearchParams({ edit: frameId, design: designRevision, view: 'design' });
    const result = mountPreview(frameId, projectPath + '/frame?' + query,
      '편집 시안', '시안 닫기', '편집 시안을 불러오는 중입니다.');
    result.designView = true;
    if (conversation === designRevision) {
      result.designConversation = conversation;
      result.draftConversation.hidden = false;
    }
    notify('board:design', { frameId, designRevision });
  }

  function openPmPilot(frameId: string, mode: string) {
    if (frameId !== 'layout' || !nodes.has(frameId) || !['send', 'no-reply', 'compare', 'inspect'].includes(mode)) return;
    const comparison = mode === 'compare';
    const title = mode === 'inspect' ? 'HTML 화면' : comparison ? '입력창 여백 비교' : '메시지 전송 검토';
    const result = mountPreview(frameId, projectPath + '/frame?pm=' + mode, title, '닫기',
      mode === 'inspect' ? '클릭해서 HTML 영역을 선택하세요.' : '검토 화면을 불러오는 중입니다.');
    result.pmMode = mode;
    if (mode !== 'inspect') notify('board:pm-open', { frameId, mode });
  }

  function startOriginal(id: string, scenarioId: string) {
    const screen = frames.get(id);
    const rule = screen?.policyIds.map(key => policies.get(key)).find(item =>
      item!.scenarios.some(scenario => scenario.frameId === id && scenario.id === scenarioId));
    const node = nodes.get(id);
    if (!rule || !node) return;
    closePreview();
    node.parentElement!.querySelector<HTMLElement>(`[data-policy-id="${CSS.escape(rule.id)}"]`)?.click();
    legacyInspector.querySelector<HTMLElement>(`[data-scenario-id="${CSS.escape(scenarioId)}"]`)?.click();
    select(id);
    if (node.dataset.run) {
      activeExample = id;
      notify('board:example', { frameId: id, scenario: scenarioId });
    }
  }

  new MutationObserver(() => {
    if (!activeExample || nodes.get(activeExample)?.dataset.run) return;
    activeExample = undefined;
    notify('board:example');
  }).observe(world, { subtree: true, attributes: true, attributeFilter: ['data-run'] });

  function areaPosition(current: Preview, { x, y, region }: AreaPoint): AreaPoint {
    const box = current.frame.getBoundingClientRect();
    return {
      x: box.left + x * box.width, y: box.top + y * box.height,
      region: region && { top: box.top + region.top * box.height, bottom: box.top + region.bottom * box.height },
    };
  }

  function publishAreaPosition() {
    if (preview?.areaPoint) notify('board:area-position', { frameId: preview.frameId, point: areaPosition(preview, preview.areaPoint) });
  }

  function publish() {
    const frameList = [...frames.values()].map(frame => ({
      ...frame, policies: frame.policyIds.map(id => {
        const rule = policies.get(id)!;
        return {
          id, title: rule.title, markdown: rule.markdown, status: rule.status, source: rule.source,
          scenarios: rule.scenarios.filter(scenario => scenario.frameId === frame.id)
            .map(({ id, title }) => ({ id, title })),
        };
      }),
    }));
    notify('board:ready', { frames: frameList, selected, zoom: zoom.value, compact: compact.matches });
    notify('board:batch', { ids: [...batch], mode: marqueeMode });
  }

  function refreshTags() {
    for (const [id, node] of nodes) {
      const label = node.querySelector<HTMLElement>('.artboard-text span');
      if (label) label.dataset.policyState = statusFor(frames.get(id)!);
    }
  }

  function changeBatch(ids: Set<string>, mode = marqueeMode) {
    batch = ids;
    marqueeMode = mode;
    viewport.toggleAttribute('data-marquee-mode', mode);
    selectionSurface.hidden = !mode;
    refreshSelection();
    notify('board:batch', { ids: [...batch], mode });
  }

  function toggleBatch(id: string) {
    if (!frames.has(id)) return;
    const next = new Set(batch);
    if (!next.delete(id)) next.add(id);
    changeBatch(next);
  }

  function marqueePoint(event: MouseEvent): Point {
    const bounds = viewport.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(viewport.clientWidth, event.clientX - bounds.left)),
      y: Math.max(0, Math.min(viewport.clientHeight, event.clientY - bounds.top)),
    };
  }

  function marqueeBounds(from: Point, to: Point): Edges {
    return { left: Math.min(from.x, to.x), top: Math.min(from.y, to.y),
      right: Math.max(from.x, to.x), bottom: Math.max(from.y, to.y) };
  }

  function marqueeHits(area: Edges) {
    const view = viewport.getBoundingClientRect();
    return [...nodes].filter(([, node]) => {
      const bounds = node.getBoundingClientRect();
      return bounds.width && bounds.height && node.getClientRects().length &&
        bounds.right > view.left + area.left && bounds.left < view.left + area.right &&
        bounds.bottom > view.top + area.top && bounds.top < view.top + area.bottom;
    }).map(([id]) => id);
  }

  function cancelMarquee() {
    const pointer = marquee?.pointer;
    marquee = undefined;
    selectionBox.hidden = true;
    viewport.removeAttribute('data-marquee-dragging');
    for (const node of nodes.values()) node.removeAttribute('data-batch-preview');
    if (pointer !== undefined && viewport.hasPointerCapture(pointer)) viewport.releasePointerCapture(pointer);
  }

  function resetBatch() {
    cancelMarquee();
    if (batch.size || marqueeMode) changeBatch(new Set(), false);
  }

  viewport.addEventListener('pointerdown', event => {
    if (drag || !event.isPrimary || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey) return;
    if (startCardDrag(event)) return;
    const blank = !targetElement(event).closest('.canvas-artboard, .canvas-file, .canvas-arrange-label, button, a, input');
    if (!marqueeMode && (event.pointerType !== 'mouse' || (!event.shiftKey && !blank))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    focusRequest++;
    viewport.focus({ preventScroll: true });
    marquee = { pointer: event.pointerId, start: marqueePoint(event), add: event.shiftKey, moved: false };
    viewport.setPointerCapture(event.pointerId);
  }, true);

  viewport.addEventListener('pointermove', event => {
    if (marquee?.pointer !== event.pointerId) {
      selectionSurface.toggleAttribute('data-move-title', !drag && event.target === selectionSurface &&
        !event.shiftKey && Boolean(dragHandle(event)));
      return;
    }
    event.stopImmediatePropagation();
    const point = marqueePoint(event);
    if (!marquee.moved && Math.hypot(point.x - marquee.start.x, point.y - marquee.start.y) < 6) return;
    marquee.moved = true;
    const box = marqueeBounds(marquee.start, point);
    selectionBox.hidden = false;
    viewport.setAttribute('data-marquee-dragging', '');
    Object.assign(selectionBox.style, { left: box.left + 'px', top: box.top + 'px',
      width: (box.right - box.left) + 'px', height: (box.bottom - box.top) + 'px' });
    const candidates = new Set(marqueeHits(box));
    for (const [id, node] of nodes) node.toggleAttribute('data-batch-preview', candidates.has(id) || (marquee.add && batch.has(id)));
  }, true);

  viewport.addEventListener('pointerup', event => {
    if (marquee?.pointer !== event.pointerId) return;
    event.stopImmediatePropagation();
    const { start, add, moved } = marquee;
    cancelMarquee();
    marqueeClick = event.pointerId;
    setTimeout(() => { if (marqueeClick === event.pointerId) marqueeClick = undefined; }, 0);
    if (moved) {
      const hits = marqueeHits(marqueeBounds(start, marqueePoint(event)));
      changeBatch(new Set(add ? [...batch, ...hits] : hits));
    } else if (marqueeMode || add) {
      const view = viewport.getBoundingClientRect();
      const point = marqueePoint(event);
      const id = [...nodes].reverse().find(([, node]) => {
        const rect = node.getBoundingClientRect();
        const x = view.left + point.x;
        const y = view.top + point.y;
        return x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom;
      })?.[0];
      if (id) toggleBatch(id);
      else if (!add && batch.size) changeBatch(new Set());
    } else if (batch.size) changeBatch(new Set());
  }, true);

  for (const name of ['pointercancel', 'lostpointercapture'] as const) viewport.addEventListener(name, event => {
    if (marquee?.pointer === event.pointerId) cancelMarquee();
  }, true);
  viewport.addEventListener('click', event => {
    if (!event.detail || (marqueeClick === undefined && !marqueeMode)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);

  let drag: CardDrag | undefined;
  let suppressClick = false;

  function dragHandle(event: MouseEvent) {
    const target = event.target === selectionSurface
      ? document.elementsFromPoint(event.clientX, event.clientY).find(element => element !== selectionSurface)
      : targetElement(event);
    const title = target?.closest<HTMLElement>('.canvas-frame-title, .canvas-file-title');
    const screenId = title?.closest<HTMLElement>('.canvas-artboard')?.dataset.frameId;
    if (marqueeMode && (!screenId || batch.size < 2 || !batch.has(screenId))) return;
    return title && { title, screenId };
  }

  function screenDragItem(id: string, together: boolean): DragItem {
    const node = nodes.get(id)!;
    const { target } = screenPlacements.get(id)!;
    const placed = arranged.frames[id];
    if (placed) return { id, kind: 'arranged', target, origin: placed };
    // Translate each selected artboard independently in the original grid. Imported
    // boards can have selected and unselected artboards in the same wrapper.
    const wrapper = pairFor(node);
    if (together || wrapper === world) {
      return { id, kind: 'gridOffset', target: node, origin: arranged.gridOffsets[id] ?? { x: 0, y: 0 } };
    }
    const saved = positions[id];
    return { id, kind: 'legacy', target: wrapper, origin: validPoint(saved) ? saved : { x: 0, y: 0 } };
  }

  function startCardDrag(event: PointerEvent) {
    if (event.shiftKey || (event.pointerType !== 'mouse' && !marqueeMode)) return false;
    const handle = dragHandle(event);
    if (!handle) return false;
    const { title, screenId } = handle;
    const together = Boolean(screenId && batch.size > 1 && batch.has(screenId));
    let items: DragItem[];
    if (screenId) {
      items = together ? [...batch].map(id => screenDragItem(id, true)) : [screenDragItem(screenId, false)];
    } else {
      const card = title.closest<HTMLElement>('.canvas-file')!;
      items = [{ id: card.dataset.canvasFileId!, kind: 'file', target: card,
        origin: { x: parseFloat(card.style.left), y: parseFloat(card.style.top) } }];
    }
    const capture = marqueeMode ? viewport : title;
    drag = { items, pointer: event.pointerId, start: { x: event.clientX, y: event.clientY }, moved: false,
      singleScreen: together ? undefined : screenId, toggleOnClick: marqueeMode ? screenId : undefined };
    focusRequest++;
    event.preventDefault();
    event.stopImmediatePropagation();
    capture.setPointerCapture(event.pointerId);
    return true;
  }

  function moveCards(items: DragItem[], delta: Point) {
    const reflow = new Set<string>();
    for (const { id, kind, target, origin } of items) {
      const position = { x: origin.x + delta.x, y: origin.y + delta.y };
      if (kind === 'arranged') {
        arranged.frames[id] = position;
        const { anchor, members } = screenPlacements.get(id)!.group;
        for (const member of id === anchor ? members : [id]) if (arranged.frames[member]) reflow.add(member);
      } else if (kind === 'file') {
        arranged.files[id] = position;
        positionCard(target, position);
      } else {
        if (kind === 'gridOffset') arranged.gridOffsets[id] = position;
        else positions[id] = position;
        translateCard(target, position);
      }
    }
    for (const id of reflow) positionScreen(id);
    updateMinimap?.();
  }

  viewport.addEventListener('pointermove', event => {
    if (drag?.pointer !== event.pointerId) return;
    const x = event.clientX - drag.start.x;
    const y = event.clientY - drag.start.y;
    if (!drag.moved) {
      if (Math.hypot(x, y) < 6) return;
      drag.moved = true;
      viewport.setAttribute('data-card-dragging', '');
      for (const { target } of drag.items) target.classList.add('frame-dragging');
    }
    const scale = cameraScale();
    moveCards(drag.items, { x: Math.round(x / scale), y: Math.round(y / scale) });
  });

  function finishDrag(event: PointerEvent) {
    if (drag?.pointer !== event.pointerId) return;
    const completed = drag;
    drag = undefined;
    if (!completed.moved) {
      if (event.type === 'pointerup' && completed.toggleOnClick) toggleBatch(completed.toggleOnClick);
      return;
    }
    viewport.removeAttribute('data-card-dragging');
    for (const { target } of completed.items) target.classList.remove('frame-dragging');
    if (event.type !== 'pointerup') {
      moveCards(completed.items, { x: 0, y: 0 });
      return;
    }
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 250);
    if (completed.items.some(item => item.kind !== 'legacy')) saveArrangement();
    if (completed.items.some(item => item.kind === 'legacy')) {
      try { localStorage.setItem(arrangementKey, JSON.stringify(positions)); } catch { /* retain this session's layout */ }
    }
    if (completed.singleScreen) select(completed.singleScreen);
  }
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) viewport.addEventListener(event, finishDrag);

  world.addEventListener('click', event => {
    const control = targetElement(event).closest('.frame-hit, .canvas-frame-title');
    const id = control?.closest<HTMLElement>('.canvas-artboard')?.dataset.frameId;
    if (!id) return;
    event.stopPropagation();
    if (suppressClick) return;
    if (marqueeMode || event.shiftKey) return toggleBatch(id);
    select(id, compact.matches);
    if (!preview && frames.get(id)?.html) openHtmlScreen(id, false);
  }, true);
  navigation.addEventListener('click', event => {
    const entry = targetElement(event).closest<HTMLElement>('[data-choice-key]');
    if (!entry) return;
    event.stopPropagation();
    if (marqueeMode || event.shiftKey) return toggleBatch(entry.dataset.choiceKey!);
    setNavigation(false, true);
    select(entry.dataset.choiceKey!, true);
  }, true);
  document.addEventListener('pointerdown', event => {
    if (layout.hasAttribute('data-screens-open') && !navigationPane.contains(event.target as Node | null)) setNavigation(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing) return;
    if (layout.hasAttribute('data-screens-open')) {
      event.preventDefault();
      setNavigation(false, true);
    } else if (batch.size || marqueeMode || marquee) {
      event.preventDefault();
      resetBatch();
    }
  });

  new MutationObserver(refreshSelection).observe(navigation, { childList: true, subtree: true });
  new MutationObserver(() => notify('board:zoom', { value: zoom.value })).observe(zoom, { childList: true, subtree: true, characterData: true });

  function setup() {
    document.body.toggleAttribute('data-compact-canvas', compact.matches);
    tablet.hidden = !compact.matches;
    notify('board:compact', { compact: compact.matches });
    if (compact.matches) {
      overview = false;
      focus(selected, true);
    } else if (frames.size > 15) {
      overview = false;
      focus(selected, true);
    } else overviewMode();
    refreshSelection();
  }
  compact.addEventListener('change', setup);
  portrait.addEventListener('change', () => {
    if (compact.matches && !overview) focus(selected, Boolean(preview));
  });

  addEventListener('message', event => {
    // Anything may be posted to this window: the checks below validate each field before use.
    const data: FrameMessage | null | undefined = event.data;
    if (data?.type === 'policy-canvas:zoom-wheel' || data?.type === 'policy-canvas:touch-pan') {
      const embedded = event.origin === 'null' ? preview?.frame :
        event.origin === location.origin ? (activeExample === undefined ? undefined : nodes.get(activeExample))?.querySelector<HTMLIFrameElement>('iframe.inline-frame') : undefined;
      if (!embedded || event.source !== embedded.contentWindow) return;
      if (data.type === 'policy-canvas:touch-pan') {
        const { dx, dy } = data;
        if (finite(dx) && finite(dy) && Math.abs(dx) <= 4096 && Math.abs(dy) <= 4096) panBy(dx, dy);
        return;
      }
      const { deltaY, x, y } = data;
      if (!finite(deltaY) || !deltaY || !finite(x) || !finite(y) || x < 0 || x > 1 || y < 0 || y > 1) return;
      const bounds = embedded.getBoundingClientRect();
      if (bounds.width && bounds.height) zoomFromPointer(deltaY, bounds.left + x * bounds.width, bounds.top + y * bounds.height);
      return;
    }
    if (preview && event.source === preview.frame.contentWindow && event.origin === 'null') {
      if (data?.type === 'policy-canvas:area') {
        if (preview.pmMode !== 'inspect' && preview.htmlMode !== 'inspect' && !preview.editing &&
            !(preview.designView && frames.get(preview.frameId)?.html)) return;
        const { anchor, section, label, htmlContext, reviewImportId, view } = data;
        const point = data.point as { x?: unknown; y?: unknown } | undefined;
        const region = data.region as { top?: unknown; bottom?: unknown } | undefined;
        preview.areaPoint = point && finite(point.x) && finite(point.y) && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1
          ? { x: point.x, y: point.y } : { x: .5, y: .5 };
        if (region && finite(region.top) && finite(region.bottom) && region.top >= 0 && region.top <= region.bottom && region.bottom <= 1) {
          preview.areaPoint.region = { top: region.top, bottom: region.bottom };
        }
        notify('board:area', { frameId: preview.frameId, anchor, section, label, htmlContext, reviewImportId, view,
          inspectHtml: preview.editing && Boolean(frames.get(preview.frameId)?.html),
          point: areaPosition(preview, preview.areaPoint) });
      } else if (preview.htmlMode === 'inspect' && data?.type === 'policy-canvas:review-import-miss') {
        notify('board:review-import-miss', { frameId: preview.frameId, reviewImportId: data.reviewImportId });
      } else if (preview.pmMode) {
        const type = data?.type;
        const comparison = preview.pmMode === 'compare';
        if (comparison && data?.type === 'policy-canvas:pm-compared' && (data.version === 'before' || data.version === 'after')) {
          const { version } = data;
          preview.status.textContent = version === 'after' ? '비교용 시안' : '현재 기준 화면';
          notify('board:pm-compared', { frameId: preview.frameId, version });
          return;
        }
        const status = comparison
          ? type === 'policy-canvas:edit-ready' ? 'ready' : type === 'policy-canvas:edit-unavailable' ? 'unavailable' : undefined
          : data?.type === 'policy-canvas:pm-step' ? data.step : undefined;
        if (!new Set<unknown>(['ready', 'unavailable', 'sent', 'answered', 'missing']).has(status)) return;
        preview.status.textContent = status === 'unavailable' ? '검토 화면을 불러오지 못했습니다.' :
          comparison ? '현재 기준 화면' : '메시지 전송 검토';
        notify('board:pm-step', { frameId: preview.frameId, mode: preview.pmMode, step: status });
      } else if (preview.designView && data?.type === 'policy-canvas:edit-ready') {
        preview.status.textContent = '편집 시안';
      } else if (preview.designView && data?.type === 'policy-canvas:edit-unavailable') {
        closePreview();
        notify('board:design-unavailable');
      } else if (preview.editing && data?.type === 'policy-canvas:edit-ready') {
        preview.status.textContent = '수정할 컴포넌트를 선택하세요.';
      } else if (preview.editing && data?.type === 'policy-canvas:edit-selected') {
        preview.status.textContent = '수정할 영역 선택됨';
        if (preview.liveEditing) pausedAreas.delete(preview.frameId);
        notify('board:edit-selected', { frameId: preview.frameId, designRevision: preview.designRevision, component: data.component,
          verifiesPreview: Boolean(preview.liveEditing), area: data.area });
      } else if (preview.editing && data?.type === 'policy-canvas:edit-resize') {
        notify('board:edit-resize', { designRevision: preview.designRevision, width: data.width, height: data.height });
      } else if (preview.editing && data?.type === 'policy-canvas:edit-move') {
        notify('board:edit-move', { designRevision: preview.designRevision, translate: data.translate });
      } else if (preview.editing && data?.type === 'policy-canvas:edit-order') {
        notify('board:edit-order', { designRevision: preview.designRevision, component: data.component, childOrder: data.childOrder });
      } else if (preview.htmlMode === 'view' && !preview.editing && data?.type === 'policy-canvas:area-draft-visible') {
        if (pausedAreas.get(preview.frameId)?.patch) {
          preview.status.textContent = data.visible ? '시안 미리보기 · 적용 전' : '시안 영역이 현재 화면에 숨겨져 있습니다.';
        }
      } else if (preview.liveEditing && data?.type === 'policy-canvas:preview-result') {
        notify('board:preview-result', { designRevision: preview.designRevision, component: data.component,
          check: data.check, changed: data.changed === true, changedSinceRequest: data.changedSinceRequest });
      } else if (preview.editing && data?.type === 'policy-canvas:edit-metrics') {
        notify('board:edit-metrics', { designRevision: preview.designRevision, component: data.component, metrics: data.metrics, measurement: data.measurement });
      } else if (preview.editing && data?.type === 'policy-canvas:edit-unavailable') {
        notify('board:edit-unavailable', { frameId: preview.frameId, designRevision: preview.designRevision });
        if (!preview.liveEditing) closePreviewFromControl();
      } else if (!preview.editing && data?.type === 'policy-canvas:pass' && data.token === preview.token) {
        preview.status.textContent = '질문과 최종 답변이 같은 대화에 표시됐습니다.';
        notify('board:pass', { token: preview.token });
      }
      return;
    }
    if (event.source !== parent || event.origin !== location.origin) return;
    const action: HostAction | null | undefined = event.data;
    switch (action?.type) {
      case 'workspace:ping': publish(); break;
      case 'workspace:canvas-files': if (Array.isArray(action.files)) showFiles(action.files); break;
      case 'workspace:place-files': {
        if (!Array.isArray(action.files)) break;
        const bounds = viewport.getBoundingClientRect();
        placeFiles(action.files, finite(action.x) ? action.x : bounds.left + bounds.width * .25,
          finite(action.y) ? action.y : bounds.top + bounds.height * .25);
        break;
      }
      case 'workspace:focus': focus(selected, true); break;
      case 'workspace:show-screen': select(action.id, true, action.keepBatch === true); break;
      case 'workspace:all': overviewMode(); break;
      case 'workspace:auto-arrange': autoArrange(); break;
      case 'workspace:batch-mode':
        cancelMarquee();
        changeBatch(batch, action.enabled === true);
        break;
      case 'workspace:batch-clear': resetBatch(); break;
      case 'workspace:zoom': byId(action.increment > 0 ? 'canvas-zoom-in' : 'canvas-zoom-out')?.click(); break;
      case 'workspace:screens': setNavigation(!layout.hasAttribute('data-screens-open')); break;
      case 'workspace:example': startOriginal(action.id, action.scenario); break;
      case 'workspace:example-close':
        if (action.id === activeExample) nodes.get(action.id)?.querySelector<HTMLElement>('.inline-actions > button:last-child')?.click();
        break;
      case 'workspace:design-open': showDesign(action.id, action.designRevision, action.conversation); break;
      case 'workspace:design-close':
        if (preview?.designView && preview.frameId === action.id) closePreview();
        break;
      case 'workspace:pm-open': openPmPilot(action.id, action.mode); break;
      case 'workspace:html-open': openHtmlScreen(action.id, action.inspect === true); break;
      case 'workspace:review-import':
        openHtmlScreen(action.id, true);
        if (preview?.frameId === action.id && preview.htmlMode === 'inspect') {
          preview.reviewImport = { reviewImportId: action.reviewImportId, anchor: action.anchor };
          selectImportedArea();
        }
        break;
      case 'workspace:pm-close':
        if (preview?.pmMode) closePreview();
        break;
      case 'workspace:pm-compare':
        if (preview?.pmMode === 'compare' && (action.version === 'before' || action.version === 'after')) {
          preview.frame.contentWindow?.postMessage({ type: 'policy-canvas:edit-spacing', spacing: action.spacing } satisfies FrameCommand, '*');
        }
        break;
      case 'workspace:run': startReview(action.run, action.sample); break;
      case 'workspace:edit-open': startEdit(action); break;
      case 'workspace:store-area-draft': updatePausedArea(action.frameId, action.draft); break;
      case 'workspace:area-progress':
        if (preview?.frameId === action.frameId) {
          preview.frame.contentWindow!.postMessage({ type: 'policy-canvas:area-progress', selector: action.selector, status: action.status } satisfies FrameCommand, '*');
        }
        break;
      case 'workspace:area-parent':
        preview?.frame.contentWindow?.postMessage({ type: 'policy-canvas:area-parent' } satisfies FrameCommand, '*');
        break;
      case 'workspace:area-clear':
        if (preview) preview.areaPoint = undefined;
        preview?.frame.contentWindow?.postMessage({ type: 'policy-canvas:area-clear' } satisfies FrameCommand, '*');
        break;
      case 'workspace:edit-close':
        if (preview?.liveEditing) {
          preview.frame.contentWindow!.postMessage({ type: 'policy-canvas:live-edit-close', draft: action.draft, applied: action.applied } satisfies FrameCommand, '*');
          if (action.draft) {
            pausedAreas.set(preview.frameId, action.draft);
            preview.restoredDraft = action.draft.component;
          }
          preview.editing = preview.liveEditing = false;
          preview.frame.removeAttribute('data-area-editing');
          preview.designRevision = undefined;
          preview.htmlMode = 'view';
          preview.frame.removeAttribute('data-area-inspect');
          notify('board:area-mode', { frameId: preview.frameId, open: true, active: false });
          renderPausedArea(preview, action.draft);
          preview.controls.querySelector('button')!.textContent = 'HTML 닫기';
          if (preview.areaPoint) {
            preview.areaPoint = undefined;
            notify('board:area-closed', { frameId: preview.frameId });
          }
        } else if (preview?.editing) closePreviewFromControl();
        break;
      case 'workspace:edit-spacing':
        if (preview?.editing && preview.frameId === action.frameId && preview.designRevision === action.designRevision) {
          preview.frame.contentWindow?.postMessage({ type: 'policy-canvas:edit-spacing', spacing: action.spacing } satisfies FrameCommand, '*');
        }
        break;
      case 'workspace:edit-patch':
        if (preview?.editing && preview.frameId === action.frameId && preview.designRevision === action.designRevision) {
          preview.frame.contentWindow?.postMessage({ type: 'policy-canvas:edit-patch', patch: action.patch, applied: action.applied, resizable: action.resizable,
            reorderable: action.reorderable, measurement: action.measurement, verify: action.verify, comparePrevious: action.comparePrevious } satisfies FrameCommand, '*');
        }
        break;
      case 'workspace:state': draftTags = action.tags; refreshTags(); refreshSelection(); break;
      case 'workspace:context':
        workTarget = action.target;
        references = new Set(action.references);
        refreshSelection();
        break;
    }
  });
  showImage(nodes.get(selected));
  new MutationObserver(() => {
    updateImages();
    updateMinimap?.();
    publishAreaPosition();
  }).observe(world, { subtree: true, attributes: true, attributeFilter: ['style'] });
  // A compact inspector can resize the iframe while the browser viewport stays the same.
  const hostWindow = hostControls ? parent : window;
  let hostWidth = hostWindow.innerWidth;
  let hostHeight = hostWindow.innerHeight;
  new ResizeObserver(() => {
    const width = hostWindow.innerWidth;
    const height = hostWindow.innerHeight;
    const hostLayoutResize = hostControls && compact.matches && width === hostWidth && height === hostHeight;
    hostWidth = width;
    hostHeight = height;
    if (firstVisible && !overview && !hostLayoutResize) focus(selected, true);
    updateImages();
    updateMinimap?.();
    publishAreaPosition();
  }).observe(viewport);
  refreshTags();
  setup();
  publish();
})();
