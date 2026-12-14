export function createBoardTransport({
  board,
  location,
  projectUrl,
  readStoredScreen,
  timeoutMs = 12000,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  let timer;
  let visible = false;
  const clear = () => clearTimer(timer);
  return {
    post: (type, detail = {}) => board.contentWindow?.postMessage({ type, ...detail }, location.origin),
    listen: handlers => addEventListener('message', event => {
      if (event.source !== board.contentWindow || event.origin !== location.origin) return;
      const item = event.data;
      if (typeof item?.type === 'string' && Object.hasOwn(handlers, item.type)) handlers[item.type](item);
    }),
    clearTimer: clear,
    isVisible: () => visible,
    markVisible: value => { visible = value; },
    open({ retry = false, requestedScreen, requestedFromUrl, onBeforeLoad, onLoadTimeout }) {
      clear();
      visible = false;
      onBeforeLoad?.();
      const url = new URL(projectUrl('/canvas-board'), location.origin);
      url.searchParams.set('controls', 'host');
      let requested = requestedScreen ?? requestedFromUrl();
      if (!requested) requested = readStoredScreen();
      if (/^[a-z0-9-]{1,100}$/.test(requested ?? '')) url.searchParams.set('screen', requested);
      if (retry) url.searchParams.set('retry', Date.now());
      board.src = url.href;
      board.hidden = false;
      timer = setTimer(onLoadTimeout, timeoutMs);
    },
  };
}
