(() => {
  const byId = id => document.getElementById(id);
  const viewport = byId('policy-canvas-viewport');
  const world = byId('canvas-world');
  const layout = viewport?.closest('.canvas-layout');
  if (!world || !layout) return;
  const catalog = JSON.parse(byId('policy-canvas-data').textContent);
  const policies = new Map(catalog.policies.map(policy => [policy.id, policy]));
  const frames = new Map(catalog.frames.map(({ image, ...screen }) => [screen.id, screen]));
  const nodes = new Map([...world.querySelectorAll('.canvas-artboard')].map(node => [node.dataset.frameId, node]));
  const pairFor = node => node.parentElement;
  const arrangementKey = 'policy-canvas.arrangement.' + [...frames.keys()].join('.');
  let positions = {};
  try {
    const saved = JSON.parse(localStorage.getItem(arrangementKey) || '{}');
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) positions = saved;
  } catch { /* use the original grid */ }
  for (const [id, node] of nodes) {
    const position = positions[id];
    if (Number.isFinite(position?.x) && Number.isFinite(position?.y)) {
      pairFor(node).style.translate = position.x + 'px ' + position.y + 'px';
    }
  }
  const compact = parent.matchMedia('(max-width: 1024px), (pointer: coarse) and (max-width: 1440px)');
  const portrait = parent.matchMedia('(orientation: portrait)');
  const notify = (type, detail = {}) => parent.postMessage({ type, ...detail }, location.origin);
  const legacyInspector = byId('policy-inspector');
  const zoom = document.querySelector('.canvas-tools output');
  const makeButton = (label, onClick) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', onClick);
    return button;
  };
  let selected = frames.keys().next().value;
  let overview = !compact.matches;
  let focusRequest = 0;
  let preview;
  let draftTags = {};

  byId('screens-heading').textContent = '화면';
  const navigation = byId('canvas-screens');
  const stage = viewport.parentElement;
  const tablet = document.createElement('div');
  tablet.className = 'tablet-tools';
  tablet.setAttribute('role', 'group');
  tablet.setAttribute('aria-label', '태블릿 화면 이동');
  const name = document.createElement('span');
  name.setAttribute('aria-live', 'polite');
  const move = step => {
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

  function wheel(values) {
    viewport.dispatchEvent(new WheelEvent('wheel', { cancelable: true, ...values }));
  }

  function boundsOf(targets) {
    const boxes = targets.map(target => target.getBoundingClientRect());
    const left = Math.min(...boxes.map(box => box.left));
    const top = Math.min(...boxes.map(box => box.top));
    return { left, top, width: Math.max(...boxes.map(box => box.right)) - left,
      height: Math.max(...boxes.map(box => box.bottom)) - top };
  }

  function fitFrames(targets, fullHeight) {
    if (!targets.length) return;
    const ticket = ++focusRequest;
    requestAnimationFrame(() => {
      if (ticket !== focusRequest) return;
      const view = viewport.getBoundingClientRect();
      const frame = boundsOf(targets);
      if (!view.width || !view.height || !frame.width || !frame.height) return;
      const scale = parseFloat(viewport.style.getPropertyValue('--camera-zoom')) || 1;
      const height = view.height - (compact.matches ? 96 : 48);
      const limit = fullHeight ? height / (frame.height / scale) : 1;
      const nextZoom = Math.max(.03, Math.min(1, (view.width - 48) / (frame.width / scale), limit));
      wheel({
        ctrlKey: true, deltaY: -300 * Math.log(nextZoom / scale),
        clientX: view.left + view.width / 2, clientY: view.top + view.height / 2,
      });
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (ticket !== focusRequest) return;
        const currentView = viewport.getBoundingClientRect();
        const currentFrame = boundsOf(targets);
        const room = currentView.height - (compact.matches ? 68 : 0);
        const visible = Math.min(room - 48, currentFrame.height);
        wheel({
          deltaX: currentFrame.left + currentFrame.width / 2 - (currentView.left + currentView.width / 2),
          deltaY: currentFrame.top - (currentView.top + (room - visible) / 2),
        });
      }));
    });
  }

  function focus(id, fullHeight = false) {
    const target = nodes.get(id);
    fitFrames(target ? [target] : [], fullHeight);
  }

  function overviewMode() {
    overview = true;
    fitFrames([...nodes.values()], true);
    refreshSelection();
  }

  function closeNavigation() {
    if (layout.dataset.panel === 'screens') byId('canvas-screen-toggle').click();
  }

  function refreshSelection() {
    const ids = [...frames.keys()];
    const index = ids.indexOf(selected);
    name.textContent = overview ? '전체 화면' : frames.get(selected)?.title ?? '';
    previous.disabled = index <= 0;
    next.disabled = index >= ids.length - 1;
    for (const [id, node] of nodes) node.toggleAttribute('data-workspace-selected', id === selected);
    for (const row of navigation.querySelectorAll('[data-choice-key]')) {
      const active = row.dataset.choiceKey === selected;
      row.toggleAttribute('data-workspace-current', active);
      row.querySelector('button')?.setAttribute('aria-pressed', String(active));
    }
  }

  function select(id, fit = false) {
    if (!frames.has(id)) return;
    closeNavigation();
    selected = id;
    overview = false;
    refreshSelection();
    notify('board:selected', { id });
    if (fit) focus(id);
  }

  function endPreview() {
    if (!preview) return;
    preview.frame.remove();
    preview.image.hidden = false;
    preview.hit.hidden = false;
    preview.controls.replaceChildren();
    delete preview.node.dataset.live;
    preview = undefined;
  }

  function startReview(run, sample) {
    const node = nodes.get(run?.frameId);
    if (!node || !/^[a-f0-9]{48}$/.test(run.token) || run.frame !== '/frame?run=' + run.token) return;
    endPreview();
    world.querySelector('.canvas-artboard[data-live] .inline-actions > button:last-child')?.click();
    const media = node.querySelector('.artboard-preview');
    const image = media.querySelector('img');
    const hit = media.querySelector('.frame-hit');
    const controls = node.querySelector('.inline-controls');
    const frame = document.createElement('iframe');
    const close = makeButton('실행 닫기', () => {
      endPreview();
      notify('board:closed-run', { token: run.token });
    });
    const status = document.createElement('span');
    status.textContent = '검수 문장 «' + sample + '»을 보내고 응답 완료를 누르세요.';
    controls.append(status, close);
    frame.className = 'inline-frame';
    frame.title = frames.get(run.frameId).title + ' · 승인 정책 검수';
    frame.setAttribute('sandbox', 'allow-scripts allow-forms');
    frame.src = run.frame;
    image.hidden = true;
    hit.hidden = true;
    node.dataset.live = 'true';
    media.append(frame);
    preview = { ...run, frame, node, image, hit, controls, status };
    select(run.frameId);
    focus(run.frameId, true);
  }

  function startOriginal(id, scenarioId) {
    const screen = frames.get(id);
    const rule = screen?.policyIds.map(key => policies.get(key)).find(item =>
      item.scenarios.some(scenario => scenario.frameId === id && scenario.id === scenarioId));
    const node = nodes.get(id);
    if (!rule || !node) return;
    if (preview) {
      notify('board:closed-run', { token: preview.token });
      endPreview();
    }
    node.parentElement.querySelector(`[data-policy-id="${CSS.escape(rule.id)}"]`)?.click();
    legacyInspector.querySelector(`[data-scenario-id="${CSS.escape(scenarioId)}"]`)?.click();
    select(id);
  }

  function requestNavigation() {
    if (!compact.matches) return;
    byId('canvas-screen-toggle').click();
    notify('board:screens', { open: layout.dataset.panel === 'screens' });
  }

  function publish() {
    const frameList = [...frames.values()].map(frame => ({
      ...frame, policies: frame.policyIds.map(id => {
        const rule = policies.get(id);
        return {
          id, title: rule.title, markdown: rule.markdown,
          scenarios: rule.scenarios.filter(scenario => scenario.frameId === frame.id)
            .map(({ id, title }) => ({ id, title })),
        };
      }),
    }));
    notify('board:ready', { frames: frameList, selected, zoom: zoom.value, compact: compact.matches });
  }

  function refreshTags() {
    for (const [id, node] of nodes) {
      const label = node.querySelector('.artboard-text span');
      if (label) label.dataset.policyState = draftTags[id] ?? '';
    }
  }

  let drag;
  let suppressClick = false;
  world.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'mouse' || event.button !== 0 || event.shiftKey) return;
    const title = event.target.closest('.canvas-frame-title');
    if (!title) return;
    const node = title.closest('.canvas-artboard');
    const id = node.dataset.frameId;
    const position = positions[id];
    focusRequest++;
    drag = { title, node, id, pointer: event.pointerId, startX: event.clientX, startY: event.clientY,
      originX: Number.isFinite(position?.x) ? position.x : 0, originY: Number.isFinite(position?.y) ? position.y : 0 };
    title.setPointerCapture(event.pointerId);
    event.stopPropagation();
  }, true);
  world.addEventListener('pointermove', event => {
    if (drag?.pointer !== event.pointerId) return;
    const x = event.clientX - drag.startX;
    const y = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(x, y) < 6) return;
    drag.moved = true;
    const scale = parseFloat(viewport.style.getPropertyValue('--camera-zoom')) || 1;
    positions[drag.id] = { x: Math.round(drag.originX + x / scale), y: Math.round(drag.originY + y / scale) };
    const position = positions[drag.id];
    const pair = pairFor(drag.node);
    pair.style.translate = position.x + 'px ' + position.y + 'px';
    pair.classList.add('frame-dragging');
  });
  function finishDrag(event) {
    if (drag?.pointer !== event.pointerId) return;
    const completed = drag;
    drag = undefined;
    if (!completed.moved) return;
    pairFor(completed.node).classList.remove('frame-dragging');
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 250);
    try { localStorage.setItem(arrangementKey, JSON.stringify(positions)); } catch { /* retain this session's layout */ }
    select(completed.id);
  }
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) world.addEventListener(event, finishDrag);

  world.addEventListener('click', event => {
    const control = event.target.closest('.frame-hit, .canvas-frame-title');
    const id = control?.closest('.canvas-artboard')?.dataset.frameId;
    if (!id) return;
    event.stopPropagation();
    if (suppressClick) return;
    select(id, compact.matches);
  }, true);
  navigation.addEventListener('click', event => {
    const entry = event.target.closest('[data-choice-key]');
    if (!entry) return;
    event.stopPropagation();
    select(entry.dataset.choiceKey, true);
    notify('board:screens', { open: false });
  }, true);

  new MutationObserver(refreshSelection).observe(navigation, { childList: true, subtree: true });
  new MutationObserver(() => notify('board:zoom', { value: zoom.value })).observe(zoom, { childList: true, subtree: true, characterData: true });

  function setup() {
    document.body.toggleAttribute('data-compact-canvas', compact.matches);
    tablet.hidden = !compact.matches;
    notify('board:compact', { compact: compact.matches });
    if (compact.matches) {
      overview = false;
      requestAnimationFrame(() => focus(selected));
    } else overviewMode();
    refreshSelection();
  }
  compact.addEventListener('change', setup);
  portrait.addEventListener('change', () => {
    if (compact.matches && !overview) focus(selected, Boolean(preview));
  });

  addEventListener('message', event => {
    if (preview && event.source === preview.frame.contentWindow && event.origin === 'null' &&
        event.data?.type === 'policy-canvas:pass' && event.data.token === preview.token) {
      preview.status.textContent = '질문과 최종 답변이 같은 대화에 표시됐습니다.';
      notify('board:pass', { token: preview.token });
      return;
    }
    if (event.source !== parent || event.origin !== location.origin) return;
    const action = event.data;
    switch (action?.type) {
      case 'workspace:ping': publish(); break;
      case 'workspace:focus': focus(selected, true); break;
      case 'workspace:all': overviewMode(); break;
      case 'workspace:zoom': byId(action.increment > 0 ? 'canvas-zoom-in' : 'canvas-zoom-out')?.click(); break;
      case 'workspace:screens': requestNavigation(); break;
      case 'workspace:example': startOriginal(action.id, action.scenario); break;
      case 'workspace:run': startReview(action.run, action.sample); break;
      case 'workspace:state': draftTags = action.tags; refreshTags(); break;
    }
  });
  setup();
  publish();
})();
