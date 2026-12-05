(() => {
  const byId = id => document.getElementById(id);
  const viewport = byId('policy-canvas-viewport');
  const world = byId('canvas-world');
  if (!viewport || !world) return;
  const layout = viewport.closest('.canvas-layout');
  const compact = matchMedia('(max-width: 1024px), (pointer: coarse) and (max-width: 1440px)');
  const portrait = matchMedia('(orientation: portrait)');

  const notify = (type, payload = {}) => parent.postMessage({ type, ...payload }, location.origin);
  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const button = (label, action) => {
    const node = element('button', 'secondary', label);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  };

  const pair = element('section', 'screen-pair fresh-policy-pair');
  const artboard = element('article', 'canvas-artboard fresh-policy-board');
  artboard.dataset.frameId = 'policy-canvas-draft';
  const caption = element('div', 'artboard-text');
  const captionTitle = element('strong', 'fresh-policy-caption', '새 정책 검수');
  const captionStatus = element('span', '', '일반 챗봇 · 데스크톱');
  const preview = element('div', 'artboard-preview');
  const overlay = element('aside', 'policy-sheet fresh-policy-sheet');
  const title = element('h3', '', '새 정책 원문');
  const source = element('pre', 'fresh-policy-source');
  const sample = element('p', 'fresh-policy-sample');
  const actions = element('div', 'fresh-policy-actions');
  const nav = button('새 정책 검수', () => selectCanvasFrame(artboard));
  nav.className = 'secondary fresh-policy-nav';
  nav.hidden = true;
  byId('canvas-screens')?.after(nav);

  let draft;
  let active;
  let live;
  let passed = false;
  let current = world.querySelector('.canvas-artboard');
  let overview = false;
  let focusRequest = 0;
  const open = button('정책 작성·승인', () => notify('board:open-policy'));
  const run = button('프로토타입', () => notify('board:run'));
  const stop = button('실행 닫기', () => {
    stopRun();
    notify('board:closed-run');
  });
  caption.append(captionTitle, captionStatus, run);
  actions.append(open, stop);
  overlay.append(title, source, sample, actions);
  artboard.append(caption, preview);
  pair.append(artboard, overlay);
  const placeholder = world.querySelector('[data-frame-id="layout"] .artboard-preview img')?.cloneNode();
  if (placeholder) {
    placeholder.alt = '일반 챗봇 기준 화면';
    preview.append(placeholder);
  }
  const previewLink = button('새 정책 검수 화면에 맞춤', () => {
    selectCanvasFrame(artboard);
    notify('board:open-policy');
  });
  previewLink.className = 'frame-hit';
  preview.append(previewLink);

  const compactTools = element('div', 'tablet-focus-tools');
  compactTools.setAttribute('role', 'group');
  compactTools.setAttribute('aria-label', '태블릿 화면 이동');
  const screenName = element('span', 'tablet-frame-name');
  screenName.setAttribute('aria-live', 'polite');
  const previous = button('이전', () => moveFrame(-1));
  previous.setAttribute('aria-label', '이전 화면');
  const next = button('다음', () => moveFrame(1));
  next.setAttribute('aria-label', '다음 화면');
  const fit = button('한 화면 맞춤', () => selectCanvasFrame(current, true));
  const readPolicy = button('정책 읽기', () => {
    if (current === artboard) notify('board:open-policy');
    else current?.querySelector('.frame-hit')?.click();
  });
  compactTools.append(screenName, previous, next, fit, readPolicy);
  document.querySelector('.stage-heading')?.append(compactTools);

  function updateFocusTools() {
    const frames = [...world.querySelectorAll('.canvas-artboard')];
    const index = frames.indexOf(current);
    const name = current?.querySelector('.canvas-frame-title, .fresh-policy-caption')?.textContent;
    screenName.textContent = overview ? '전체 화면' : name || '';
    previous.disabled = index <= 0;
    next.disabled = index < 0 || index >= frames.length - 1;
  }

  function moveFrame(offset) {
    const frames = [...world.querySelectorAll('.canvas-artboard')];
    const target = frames[frames.indexOf(current) + offset];
    if (target) selectCanvasFrame(target);
  }

  function closeLegacyPanel() {
    if (layout?.dataset.panel === 'screens') byId('canvas-screen-toggle')?.click();
    if (layout?.dataset.panel === 'inspector') document.querySelector('#policy-inspector .inspector-heading button')?.click();
  }

  function selectCanvasFrame(target, fitHeight = !compact.matches) {
    if (!target?.isConnected) return;
    closeLegacyPanel();
    current = target;
    overview = false;
    updateFocusTools();
    const request = ++focusRequest;
    const wheel = values => viewport.dispatchEvent(new WheelEvent('wheel', { cancelable: true, ...values }));
    requestAnimationFrame(() => {
      if (request !== focusRequest) return;
      const view = viewport.getBoundingClientRect();
      const bounds = target.getBoundingClientRect();
      if (view.width <= 0 || view.height <= 0 || !bounds.width || !bounds.height) return;
      const scale = parseFloat(viewport.style.getPropertyValue('--camera-zoom')) || 1;
      const width = bounds.width / scale;
      const height = bounds.height / scale;
      const scaleLimit = fitHeight ? (view.height - 48) / height : 1;
      const targetScale = Math.max(.03, Math.min(1, (view.width - 48) / width, scaleLimit));
      wheel({ ctrlKey: true, clientX: view.left + view.width / 2, clientY: view.top + view.height / 2,
        deltaY: -300 * Math.log(targetScale / scale) });
      // The imported camera paints asynchronously. Measure the scaled frame before panning.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (request !== focusRequest) return;
        const area = viewport.getBoundingClientRect();
        const frame = target.getBoundingClientRect();
        const visibleHeight = Math.min(area.height - 48, frame.height);
        wheel({
          deltaX: frame.left + frame.width / 2 - (area.left + area.width / 2),
          deltaY: frame.top - (area.top + (area.height - visibleHeight) / 2),
        });
        viewport.focus({ preventScroll: true });
      }));
    });
  }

  byId('canvas-fit')?.addEventListener('click', () => {
    focusRequest++;
    if (!compact.matches) return;
    overview = true;
    updateFocusTools();
  });
  byId('canvas-screens')?.addEventListener('click', event => {
    if (!compact.matches) return;
    const entry = event.target.closest('[data-choice-key]');
    if (!entry) return;
    const target = [...world.querySelectorAll('.canvas-artboard')].find(frame => frame.dataset.frameId === entry.dataset.choiceKey);
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    selectCanvasFrame(target);
  }, true);
  byId('policy-inspector')?.addEventListener('click', event => {
    if (compact.matches && event.isTrusted && event.target.closest('.inspector-heading button')) {
      selectCanvasFrame(current);
    }
  });
  byId('canvas-inspector-toggle')?.addEventListener('click', event => {
    if (!compact.matches || !current) return;
    if (current === artboard) {
      event.stopImmediatePropagation();
      notify('board:open-policy');
    } else if (!current.hasAttribute('data-current')) current.querySelector('.frame-hit')?.click();
  }, true);
  new MutationObserver(entries => {
    if (!compact.matches) return;
    const selected = entries.findLast(entry => entry.target.hasAttribute('data-current'))?.target;
    if (selected) {
      current = selected;
      overview = false;
      updateFocusTools();
    }
  }).observe(world, { subtree: true, attributes: true, attributeFilter: ['data-current'] });

  function setupCompact() {
    compactTools.hidden = !compact.matches;
    document.body.toggleAttribute('data-compact-canvas', compact.matches);
    if (compact.matches) requestAnimationFrame(() => selectCanvasFrame(current));
    else byId('canvas-fit')?.click();
  }
  function restoreOnRotate() {
    if (compact.matches && !overview && !layout?.dataset.panel) selectCanvasFrame(current, Boolean(live));
  }
  compact.addEventListener('change', setupCompact);
  portrait.addEventListener('change', restoreOnRotate);
  if (compact.matches) setupCompact();
  else compactTools.hidden = true;

  function stopRun() {
    active = undefined;
    passed = false;
    live?.remove();
    live = undefined;
    if (placeholder) placeholder.hidden = false;
    previewLink.hidden = false;
    sample.hidden = true;
    stop.hidden = true;
    delete artboard.dataset.live;
  }

  function render(next) {
    if (!next?.source || typeof next.source !== 'string') {
      stopRun();
      pair.remove();
      nav.hidden = true;
      draft = undefined;
      if (current === artboard) selectCanvasFrame(world.querySelector('.canvas-artboard'));
      updateFocusTools();
      return;
    }
    if (draft?.digest !== next.digest) stopRun();
    draft = next;
    captionTitle.textContent = next.title;
    captionStatus.textContent = active ? (passed ? '검수 통과' : '검수 실행 중') :
      next.approved ? (next.tested ? '검수 통과' : '승인됨') : '기준 화면 · 승인 대기';
    source.textContent = next.source;
    run.disabled = !next.approved;
    nav.hidden = false;
    if (!pair.isConnected) {
      world.append(pair);
      if (!compact.matches) requestAnimationFrame(() => byId('canvas-fit')?.click());
    }
    updateFocusTools();
  }

  function start(value) {
    if (!draft?.approved || !value || !/^\/frame\?run=[0-9a-f]{48}$/.test(value.frame) ||
        !/^[0-9a-f]{48}$/.test(value.token) || value.frame !== '/frame?run=' + value.token) return;
    stopRun();
    active = value;
    live = element('iframe', 'inline-frame');
    live.title = '승인한 정책 검수 화면';
    live.setAttribute('sandbox', 'allow-scripts allow-forms');
    live.src = value.frame;
    preview.append(live);
    if (placeholder) placeholder.hidden = true;
    previewLink.hidden = true;
    stop.hidden = false;
    sample.hidden = false;
    sample.textContent = '검수 문장 «' + draft.sample + '»을 전송한 뒤 응답 완료를 누르세요.';
    artboard.dataset.live = 'true';
    captionStatus.textContent = '검수 실행 중';
    selectCanvasFrame(artboard, true);
  }

  addEventListener('message', event => {
    if (live && event.source === live.contentWindow && event.origin === 'null' &&
        event.data?.type === 'policy-canvas:pass' && event.data.token === active?.token) {
      passed = true;
      captionStatus.textContent = '검수 통과';
      sample.hidden = true;
      notify('board:pass', { token: active.token });
      return;
    }
    if (event.source !== parent || event.origin !== location.origin) return;
    switch (event.data?.type) {
      case 'workspace:ping': notify('board:ready'); break;
      case 'workspace:policy': render(event.data.draft); break;
      case 'workspace:run': start(event.data.run); break;
    }
  });
  notify('board:ready');
})();
