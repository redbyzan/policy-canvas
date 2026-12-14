import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Explicit, user-maintained relations for Auto Arrange. Read-only here; unreadable or malformed input means no relations.
export function readCanvasRelations(projectRoot: string | null) {
  const ids = (value: unknown, pattern: RegExp) => Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && pattern.test(item)).slice(0, 200) : [];
  const frame = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
  const file = /^file-[a-f0-9]{32}$/;
  try {
    if (!projectRoot) return {};
    const saved = JSON.parse(readFileSync(resolve(projectRoot, 'canvas-relations.json'), 'utf8'));
    if (saved?.version !== 1) return {};
    const list = (value: unknown) => Array.isArray(value)
      ? value.slice(0, 100).filter((item): item is Record<string, unknown> =>
        Boolean(item) && typeof item === 'object' && !Array.isArray(item))
      : [];
    return {
      flows: list(saved.flows).map(item => ({ title: typeof item.title === 'string' ? item.title.slice(0, 80) : '', steps: ids(item.steps, frame) })),
      variants: list(saved.variants).filter(item => typeof item.of === 'string' && frame.test(item.of))
        .map(item => ({ of: item.of, frames: ids(item.frames, frame) })),
      materials: list(saved.materials).filter(item => typeof item.for === 'string' && frame.test(item.for))
        .map(item => ({ for: item.for, files: ids(item.files, file) })),
    };
  } catch { return {}; }
}
