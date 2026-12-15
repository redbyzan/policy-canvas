type Handlers = Record<string, (message: { type: string; [key: string]: unknown }) => void>;

type OpenOptions = {
  retry?: boolean;
  requestedScreen?: string | null;
  requestedFromUrl: () => string | null | undefined;
  onBeforeLoad?: () => void;
  onLoadTimeout: () => void;
};

type TransportOptions = {
  board: HTMLIFrameElement;
  location: Pick<Location, 'origin'>;
  projectUrl: (path: string) => string;
  readStoredScreen: () => string | null | undefined;
  timeoutMs?: number;
  setTimer?: (handler: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
};

export function createBoardTransport({
  board, location, projectUrl, readStoredScreen, timeoutMs = 12000,
  setTimer = (handler, ms) => setTimeout(handler, ms),
  clearTimer = timer => clearTimeout(timer as ReturnType<typeof setTimeout>),
}: TransportOptions) {
  let timer: unknown;
  let visible = false;
  const clear = () => clearTimer(timer);
  return {
    post: (type: string, detail: Record<string, unknown> = {}) =>
      board.contentWindow?.postMessage({ type, ...detail }, location.origin),
    /** Registers handler groups; a message type present twice is rejected. Returns a disposer. */
    listen(...groups: Handlers[]) {
      const handlers: Handlers = Object.create(null);
      for (const group of groups) {
        for (const [type, handler] of Object.entries(group)) {
          if (Object.hasOwn(handlers, type)) throw new Error('Duplicate board message handler: ' + type);
          handlers[type] = handler;
        }
      }
      const onMessage = (event: MessageEvent) => {
        if (event.source !== board.contentWindow || event.origin !== location.origin) return;
        const item = event.data;
        if (typeof item?.type === 'string' && Object.hasOwn(handlers, item.type)) handlers[item.type]?.(item);
      };
      addEventListener('message', onMessage);
      return () => removeEventListener('message', onMessage);
    },
    clearTimer: clear,
    isVisible: () => visible,
    markVisible: (value: boolean) => { visible = value; },
    open({ retry = false, requestedScreen, requestedFromUrl, onBeforeLoad, onLoadTimeout }: OpenOptions) {
      clear();
      visible = false;
      onBeforeLoad?.();
      const url = new URL(projectUrl('/canvas-board'), location.origin);
      url.searchParams.set('controls', 'host');
      let requested = requestedScreen ?? requestedFromUrl();
      if (!requested) requested = readStoredScreen();
      if (/^[a-z0-9-]{1,100}$/.test(requested ?? '')) url.searchParams.set('screen', requested as string);
      if (retry) url.searchParams.set('retry', String(Date.now()));
      board.src = url.href;
      board.hidden = false;
      timer = setTimer(onLoadTimeout, timeoutMs);
    },
  };
}
