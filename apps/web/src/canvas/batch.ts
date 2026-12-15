import {
  boardBatchCommandDetail, parseBoardBatch,
  type BoardBatchCommand, type BoardBatchSelection,
} from '@policy-canvas/contracts/canvas';

export type { BoardBatchCommand, BoardBatchSelection };

type Post = (type: string, detail?: Record<string, unknown>) => unknown;
type BoardMessage = { type: string; [key: string]: unknown };

const cleared: BoardBatchSelection = Object.freeze({ ids: [], mode: false }) as BoardBatchSelection;

/** View-independent batch selection store; usable with React's useSyncExternalStore. */
export function createCanvasBatch(post: Post) {
  let snapshot = cleared;
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getSnapshot: () => snapshot,
    send(command: BoardBatchCommand) {
      const [type, detail] = boardBatchCommandDetail(command);
      post(type, detail);
    },
    /** Handlers to pass to boardTransport.listen(); invalid payloads are ignored, empty ids clear. */
    boardMessages: {
      'board:batch'(message: BoardMessage) {
        const parsed = parseBoardBatch(message);
        if (parsed.kind === 'invalid') return;
        snapshot = parsed.selection;
        for (const listener of [...listeners]) listener();
      },
    },
  };
}

export type CanvasBatch = ReturnType<typeof createCanvasBatch>;
