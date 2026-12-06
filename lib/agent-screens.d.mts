import type { ProjectInventory } from './policy.mjs';

export function attachAgentScreens(board: string, root: string): {
  board: string;
  images: Map<string, { bytes: Buffer; type: string }>;
  inventory: ProjectInventory | null;
};
