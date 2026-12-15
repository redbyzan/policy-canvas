// Strict Canvas board contracts. Only messages with a narrow typed contract live here;
// every other board message keeps flowing through the generic transport path.

export interface BoardBatchSelection {
  /** Unique frame ids currently selected. An empty array is a valid cleared selection. */
  ids: string[];
  /** True while the marquee selection mode is on. */
  mode: boolean;
}

export type BoardBatchParse =
  | { kind: 'selection'; selection: BoardBatchSelection }
  | { kind: 'invalid' };

export function parseBoardBatch(value: unknown): BoardBatchParse {
  if (value === null || typeof value !== 'object') return { kind: 'invalid' };
  const { ids, mode } = value as Record<string, unknown>;
  if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string')) return { kind: 'invalid' };
  return { kind: 'selection', selection: { ids: [...new Set(ids as string[])], mode: mode === true } };
}

export type BoardBatchCommand =
  | { type: 'workspace:batch-mode'; enabled: boolean }
  | { type: 'workspace:batch-clear' };

export function boardBatchCommandDetail(command: BoardBatchCommand): [type: string, detail: Record<string, unknown>] {
  const { type, ...detail } = command;
  return [type, detail];
}
