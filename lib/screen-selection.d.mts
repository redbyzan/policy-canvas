import type { RepeatedAreaCandidate } from './composer-edit.mjs';

export interface ScreenSelection {
  artifact: string;
  label: string;
  section: { kind: string; identifier: string | null; title: string | null };
  anchor: { cssPath: string; stableId: string | null; sectionRelativeCssPath: string | null;
    tagName: string | null; textQuote: string | null; outerHtmlSnippet: string | null };
}

export function parseScreenSelection(value: unknown, artifact: string | undefined): ScreenSelection | undefined;
export type AreaViewControl = { kind: 'tab'; selector: string; label: string } | { kind: 'details'; selector: string };
export function parseAreaView(value: unknown): AreaViewControl[] | undefined;
export function parseHtmlAreaContext(value: unknown): { editableText: boolean; computed: Record<string, string>;
  tokens: Record<string, string>;
  repeatedAreas: Record<string, RepeatedAreaCandidate>;
  neighborhood: Record<string, { label: string | null; tag: string | null; editableText: boolean; bounds?: number[];
    display: string | null; direction: string | null; flexDirection: string | null; position: string | null;
    cssOrder: string | null; childCount: number; childOrder?: number[] }>;
  component?: { id: string | null; variant: string | null; classes: string[] } } | undefined;
