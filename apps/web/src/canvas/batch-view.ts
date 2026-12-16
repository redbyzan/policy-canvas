import type { BoardBatchSelection, CanvasBatch } from './batch.ts';

import type { BatchFrame, BatchFrameCatalog as FrameCatalog } from '../../../../lib/canvas-batch.mjs';
export type { BatchFrame, BatchFrameCatalog as FrameCatalog } from '../../../../lib/canvas-batch.mjs';

export type BatchView = {
  /** Stable while selection, mode, catalog size and resolved frames are unchanged. */
  readonly selection: BoardBatchSelection;
  readonly frames: readonly BatchFrame[];
  readonly catalogSize: number;
};

/**
 * Derives resolved frames from the batch selection and the (asynchronously updated) catalog.
 * Selection ids survive until the catalog knows them, so a board:batch that arrives early still resolves.
 */
export function createBatchView(batch: CanvasBatch, catalog: FrameCatalog) {
  let cached: BatchView | undefined;
  const listeners = new Set<() => void>();
  const compute = (): BatchView => {
    const selection = batch.getSnapshot();
    const frames = selection.ids.map(id => catalog.get(id)).filter((frame): frame is BatchFrame => Boolean(frame));
    const same = cached && cached.selection === selection && cached.catalogSize === catalog.size
      && cached.frames.length === frames.length && cached.frames.every((frame, index) => frame === frames[index]);
    if (cached && same) return cached;
    cached = { selection, frames, catalogSize: catalog.size };
    return cached;
  };
  const notify = () => { for (const listener of [...listeners]) listener(); };
  return {
    getSnapshot: compute,
    subscribe(listener: () => void) {
      listeners.add(listener);
      const unsubscribe = batch.subscribe(listener);
      return () => {
        listeners.delete(listener);
        unsubscribe();
      };
    },
    /** Call after the frame catalog changes (startup, reload). */
    refresh: notify,
  };
}
export type BatchViewStore = ReturnType<typeof createBatchView>;
