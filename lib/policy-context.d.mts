export interface ContextCitation { kind: string; label: string; version: string }
export interface ContextScope {
  size: number;
  index(): { id: string; kind: string; label: string; version: string; summary?: string; parent?: string; selectedBase?: true }[];
  read(id: unknown, valid?: () => boolean): Promise<{ error: string } | { id: string; label: string; version: string; text: string; truncated?: true }>;
  citations(ids: unknown): Promise<ContextCitation[]>;
  baseRead(): boolean;
}
export interface ContextSource {
  title: string;
  base?: boolean;
  prioritizePolicy?: boolean;
  status?: string;
  current(): { version: string; text: string } | undefined;
}
export interface ContextCard {
  kind: string; label: string; version: string; base?: boolean; summary?: string; parent?: ContextCard;
  read(): Promise<{ version: string; text: string } | undefined>;
}
export const contextLimits: { cards: number; reads: number; readBytes: number; totalBytes: number };
export function maskSecrets(text: string): string;
export function createContextScope(cards: ContextCard[]): ContextScope;
export function contextCards(sources: ContextSource[], root: string | undefined, project: string): Promise<ContextCard[]>;
