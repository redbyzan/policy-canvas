import { createRoot } from 'react-dom/client';
import { createCanvasBatch } from './batch.ts';
import { createBatchView } from './batch-view.ts';
import { BatchToggle, BatchToolbar } from './toolbar.tsx';
import type { BatchElements, BatchFrame, BatchSelectionMount, BatchSelectionOptions } from '../../../../lib/canvas-batch.mjs';
export type { BatchSelectionMount } from '../../../../lib/canvas-batch.mjs';

/** Mounts the toggle and action strip into their slots; both roots share one external store. */
export function mountBatchSelection({ toggleSlot, toolbarSlot, post, catalog, actions }: BatchSelectionOptions): BatchSelectionMount {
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
