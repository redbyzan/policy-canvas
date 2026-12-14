import type { DesignEditRule } from './composer-edit.mjs';

export const htmlScreenLimit: number;
export const htmlScreenTotalLimit: number;
export function htmlScreenFilename(id: string): string;
export function readHtmlScreen(root: string, file: unknown, id: string, sha256: unknown, regions?: unknown, spacing?: unknown):
  { html: string; sha256: string; regions: DesignEditRule[]; spacing: Record<string, number>; bytes: number };
