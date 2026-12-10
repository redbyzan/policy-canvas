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

export function parseHtmlAreaContext(value) {
  if (!value || typeof value !== 'object') return;
  const { computed, editableText, component, tokens } = value;
  if (!computed || typeof computed !== 'object' || Array.isArray(computed) ||
      Object.keys(computed).length > 40 || typeof editableText !== 'boolean') return;
  const bounded = item => typeof item === 'string' && item.length <= 100 ? item : null;
  return {
    editableText,
    component: component && typeof component === 'object' ? {
      id: bounded(component.id),
      variant: bounded(component.variant),
      classes: Array.isArray(component.classes) ? component.classes.slice(0, 12).map(bounded).filter(Boolean) : [],
    } : undefined,
    computed: Object.fromEntries(Object.entries(computed).filter(([name, css]) =>
      /^[a-z][a-z-]{0,40}$/.test(name) && typeof css === 'string' && css.length <= 240)),
    tokens: tokens && typeof tokens === 'object' && !Array.isArray(tokens)
      ? Object.fromEntries(Object.entries(tokens).slice(0, 160).filter(([name, css]) =>
        /^--[a-zA-Z_][\w-]{0,79}$/.test(name) && typeof css === 'string' && css.length > 0 && css.length <= 180))
      : {},
  };
}
