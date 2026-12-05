(() => {
  const byId = id => document.getElementById(id);
  const viewport = byId('policy-canvas-viewport');
  const world = byId('canvas-world');
  if (!viewport || !world) return;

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
  const nav = button('새 정책 검수', () => focus());
  nav.className = 'secondary fresh-policy-nav';
  nav.hidden = true;
  byId('canvas-screens')?.after(nav);

  let draft;
  let active;
  let live;
  let passed = false;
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
    focus();
    notify('board:open-policy');
  });
  previewLink.className = 'frame-hit';
  preview.append(previewLink);

  function ready() { notify('board:ready'); }
  function focus() {
    if (!pair.isConnected) return;
    const layout = viewport.closest('.canvas-layout');
    if (layout?.dataset.panel) byId('canvas-fit')?.click();
    requestAnimationFrame(() => {
      const view = viewport.getBoundingClientRect();
      const bounds = artboard.getBoundingClientRect();
      if (view.width <= 0 || view.height <= 0 || !bounds.width || !bounds.height) return;
      const centerX = (bounds.left + bounds.right) / 2;
      const centerY = (bounds.top + bounds.bottom) / 2;
      const scale = parseFloat(viewport.style.getPropertyValue('--camera-zoom')) || 1;
      const width = bounds.width / scale;
      const height = bounds.height / scale;
      const targetScale = Math.max(.03, Math.min(1, (view.width - 48) / width, (view.height - 48) / height));
      const wheel = values => viewport.dispatchEvent(new WheelEvent('wheel', { cancelable: true, ...values }));
      wheel({ ctrlKey: true, clientX: centerX, clientY: centerY, deltaY: -300 * Math.log(targetScale / scale) });
      wheel({ deltaX: centerX - view.left - view.width / 2, deltaY: centerY - view.top - view.height / 2 });
      viewport.focus({ preventScroll: true });
    });
  }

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
      requestAnimationFrame(() => byId('canvas-fit')?.click());
    }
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
    requestAnimationFrame(focus);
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
      case 'workspace:ping': ready(); break;
      case 'workspace:policy': render(event.data.draft); break;
      case 'workspace:run': start(event.data.run); break;
    }
  });
  ready();
})();
