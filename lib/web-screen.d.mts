import type { ContextCard } from './policy-context.mjs';

export function displayUrl(url: URL): string;
export function webScreenCard(text: string, origin: string, signal: AbortSignal): ContextCard | undefined;
