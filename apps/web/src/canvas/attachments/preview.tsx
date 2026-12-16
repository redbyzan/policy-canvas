import { useSyncExternalStore } from 'react';
import { createStore } from '../view-store.ts';

type PreviewResult = { kind: 'image'; blob: Blob } | { kind: 'image'; data: string; mediaType: string }
  | { kind: 'document'; text: string; truncated: boolean };

type View = {
  name: string; status: string; url: string; imageReady: boolean;
  text: string; documentReady: boolean; note: string;
};
const empty: View = { name: '', status: '', url: '', imageReady: false, text: '', documentReady: false, note: '' };
type Session = { controller: AbortController; trigger: HTMLElement | undefined; url?: string };

/**
 * Contents of the native #attachment-preview dialog. The dialog element stays in the HTML;
 * this owns the request, abort and object-URL lifecycle. A result is applied only while its
 * session is still the current one, so late completions after close/reopen are dropped.
 */
export function createPreview({ dialog, fallbackFocus }: {
  dialog: HTMLDialogElement; fallbackFocus: () => HTMLElement;
}) {
  const store = createStore<View>(empty);
  let current: Session | undefined;
  let closeButton: HTMLButtonElement | null = null;

  function release(session: Session | undefined) {
    session?.controller.abort();
    if (session?.url) URL.revokeObjectURL(session.url);
    if (session) session.url = undefined;
  }
  dialog.addEventListener('close', () => {
    // A close event can arrive after another attachment has opened the dialog.
    if (dialog.open || !current) return;
    const session = current;
    current = undefined;
    release(session);
    store.set(empty);
    const trigger = session?.trigger;
    (trigger?.isConnected ? trigger : fallbackFocus())?.focus({ preventScroll: true });
  });

  function Preview() {
    const view = useSyncExternalStore(store.subscribe, store.get);
    return <>
      <header className="attachment-preview-header">
        <h2 id="attachment-preview-name">{view.name}</h2>
        <button type="button" id="attachment-preview-close" className="tool" aria-label="미리보기 닫기"
          ref={el => { closeButton = el; el?.setAttribute('autofocus', ''); }}
          onClick={() => dialog.close()}>닫기</button>
      </header>
      <div className="attachment-preview-body">
        <p id="attachment-preview-status" className="screen-notes" role="status" hidden={!view.status}>{view.status}</p>
        <img id="attachment-preview-image" alt={view.imageReady ? view.name : ''} src={view.url || undefined} hidden={!view.imageReady} />
        <p id="attachment-preview-note" className="screen-notes" hidden={!view.note}>{view.note}</p>
        <pre id="attachment-preview-document" tabIndex={0} aria-label="문서 미리보기" hidden={!view.documentReady}
          ref={el => { if (el && view.documentReady) el.scrollTop = el.scrollLeft = 0; }}>{view.text}</pre>
      </div>
    </>;
  }

  async function open(name: string, kind: 'image' | 'document', trigger: HTMLElement, load: (signal: AbortSignal) => Promise<PreviewResult>) {
    release(current);
    const controller = new AbortController();
    const session: Session = { controller, trigger };
    current = session;
    store.set({ ...empty, name, status: '미리보기를 불러오는 중입니다.' });
    if (!dialog.open) dialog.showModal();
    queueMicrotask(() => { if (current === session && !dialog.contains(document.activeElement)) closeButton?.focus({ preventScroll: true }); });
    const live = () => dialog.open && current === session && !controller.signal.aborted;
    try {
      const result = await load(controller.signal);
      if (!live()) return;
      if (result.kind === 'image') {
        const blob = 'blob' in result ? result.blob :
          new Blob([Uint8Array.from(atob(result.data), char => char.charCodeAt(0))], { type: result.mediaType });
        const url = session.url = URL.createObjectURL(blob);
        const probe = new Image();
        probe.src = url;
        await probe.decode();
        if (!live()) return;
        store.set({ ...empty, name, url, imageReady: true });
      } else {
        store.set({ ...empty, name, text: result.text, documentReady: true,
          note: result.truncated ? '문서에서 추출한 텍스트 일부를 표시합니다.'
            : /\.(pdf|docx|xlsx)$/i.test(name) ? '문서에서 추출한 텍스트입니다.' : '' });
      }
    } catch (error) {
      if (!live()) return;
      release(session);
      store.set({ ...empty, name, status: kind === 'image'
        ? '이미지 미리보기를 열지 못했습니다.' : error instanceof Error ? error.message : String(error) });
    }
  }
  return { View: Preview, open };
}
