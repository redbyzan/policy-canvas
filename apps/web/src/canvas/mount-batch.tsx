import { createRoot } from 'react-dom/client';
import { createCanvasBatch } from './batch.ts';
import { createBatchView, type BatchFrame, type FrameCatalog } from './batch-view.ts';
import { BatchToggle, BatchToolbar, type BatchActions, type BatchElements } from './toolbar.tsx';

type Post = Parameters<typeof createCanvasBatch>[0];

/** Mounts the toggle and action strip into their slots; both roots share one external store. */
export function mountBatchSelection({ toggleSlot, toolbarSlot, post, catalog, actions }: {
  toggleSlot: HTMLElement; toolbarSlot: HTMLElement; post: Post; catalog: FrameCatalog; actions: BatchActions;
}) {
  const batch = createCanvasBatch(post);
  const view = createBatchView(batch, catalog);
  const elements: BatchElements = {};
  const props = { view, send: batch.send, actions, elements };
  createRoot(toggleSlot).render(<BatchToggle {...props} />);
  createRoot(toolbarSlot).render(<BatchToolbar {...props} />);
  return {
    /** Register through boardTransport.listen() before startup. */
    boardMessages: batch.boardMessages,
    refresh: view.refresh,
    frames: (): readonly BatchFrame[] => view.getSnapshot().frames,
    mode: () => view.getSnapshot().selection.mode,
    active: () => { const { selection, frames } = view.getSnapshot(); return selection.mode || frames.length > 0; },
    stopSelectionMode: () => batch.send({ type: 'workspace:batch-mode', enabled: false }),
    clear: () => batch.send({ type: 'workspace:batch-clear' }),
    elements,
  };
}
export type BatchSelectionMount = ReturnType<typeof mountBatchSelection>;
