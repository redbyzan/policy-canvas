export function parseScreenSelection(value, artifact) {
  if (!value || typeof value !== 'object' || typeof artifact !== 'string' || value.artifact !== artifact) return;
  const { anchor, section } = value;
  if (!anchor || typeof anchor.cssPath !== 'string' || !anchor.cssPath || anchor.cssPath.length > 600 ||
      !section || !['slide', 'section', 'heading', 'document'].includes(section.kind)) return;
  const short = (input, limit = 120) => typeof input === 'string' ? input.trim().slice(0, limit) : null;
  return {
    artifact,
    label: short(value.label) || '선택한 HTML 영역',
    section: { kind: section.kind, identifier: short(section.identifier), title: short(section.title) },
    anchor: {
      cssPath: anchor.cssPath,
      stableId: short(anchor.stableId),
      sectionRelativeCssPath: short(anchor.sectionRelativeCssPath, 400),
      tagName: short(anchor.tagName, 30),
      textQuote: short(typeof anchor.textQuote === 'string' ? anchor.textQuote : anchor.textQuote?.exact, 160),
      outerHtmlSnippet: short(anchor.outerHtmlSnippet, 240),
    },
  };
}
