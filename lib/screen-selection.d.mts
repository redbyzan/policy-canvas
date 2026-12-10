export interface ScreenSelection {
  artifact: string;
  label: string;
  section: { kind: string; identifier: string | null; title: string | null };
  anchor: { cssPath: string; stableId: string | null; sectionRelativeCssPath: string | null;
    tagName: string | null; textQuote: string | null; outerHtmlSnippet: string | null };
}

export function parseScreenSelection(value: unknown, artifact: string | undefined): ScreenSelection | undefined;
export function parseHtmlAreaContext(value: unknown): { editableText: boolean; computed: Record<string, string>;
  tokens: Record<string, string>;
  component?: { id: string | null; variant: string | null; classes: string[] } } | undefined;
