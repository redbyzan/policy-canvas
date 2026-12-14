export interface ScreenSelection {
  artifact: string;
  label: string;
  section: { kind: string; identifier: string | null; title: string | null };
  anchor: { cssPath: string; stableId: string | null; sectionRelativeCssPath: string | null;
    tagName: string | null; textQuote: string | null; outerHtmlSnippet: string | null };
}

export function parseScreenSelection(value: unknown, artifact: string | undefined): ScreenSelection | undefined;
