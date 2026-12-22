import { isAreaChildOrder, isHtmlAreaSelector, isNearbyAreaKey, isRepeatedAreaScope } from './composer-edit.mjs';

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

export function parseAreaView(value) {
  if (!Array.isArray(value)) return;
  return value.slice(0, 8).flatMap(item => {
    if (!isHtmlAreaSelector(item?.selector) || item.selector === 'html') return [];
    if (item.kind === 'details') return [{ kind: item.kind, selector: item.selector }];
    if (item.kind === 'tab' && typeof item.label === 'string' && item.label.length > 0 && item.label.length <= 120) {
      return [{ kind: item.kind, selector: item.selector, label: item.label }];
    }
    return [];
  });
}

export function parseHtmlAreaContext(value) {
  if (!value || typeof value !== 'object') return;
  const { computed, editableText, component, tokens, neighborhood, repeatedAreas } = value;
  if (!computed || typeof computed !== 'object' || Array.isArray(computed) ||
      Object.keys(computed).length > 48 || typeof editableText !== 'boolean') return;
  const bounded = item => typeof item === 'string' && item.length <= 100 ? item : null;
  const nearbyAreas = Object.fromEntries(Object.entries(neighborhood && typeof neighborhood === 'object' ? neighborhood : {})
    .slice(0, 48).flatMap(([key, area]) => {
      if ((key !== '0:' && !isNearbyAreaKey(key)) || !area || typeof area !== 'object' ||
          typeof area.editableText !== 'boolean' || !Number.isInteger(area.childCount) || area.childCount < 0) return [];
      const bounds = Array.isArray(area.bounds) && area.bounds.length === 4 &&
        area.bounds.every(number => Number.isInteger(number) && Math.abs(number) <= 50_000) ? area.bounds : undefined;
      const order = isAreaChildOrder(area.childOrder) && area.childOrder.length === area.childCount ? area.childOrder : undefined;
      return [[key, {
        label: bounded(area.label), tag: bounded(area.tag), editableText: area.editableText, bounds,
        display: bounded(area.display), direction: bounded(area.direction), flexDirection: bounded(area.flexDirection),
        position: bounded(area.position), cssOrder: bounded(area.cssOrder), childCount: area.childCount, childOrder: order,
      }]];
    }));
  const groups = Object.fromEntries(Object.entries(repeatedAreas && typeof repeatedAreas === 'object' ? repeatedAreas : {})
    .slice(0, 48).flatMap(([key, entry]) => {
      if (!Object.hasOwn(nearbyAreas, key) || !entry || !Number.isInteger(entry.count) ||
          entry.count < 2 || entry.count > 9999 || typeof entry.editableText !== 'boolean' ||
          typeof entry.primary !== 'string' || entry.primary.length > 120 ||
          !Array.isArray(entry.labels) || !entry.labels.length || entry.labels.length > 16 ||
          entry.labels.some(label => typeof label !== 'string' || !label.trim() || label.length > 100) ||
          !(entry.childCount === null || Number.isInteger(entry.childCount) && entry.childCount >= 0 && entry.childCount <= 256)) return [];
      const scope = isRepeatedAreaScope(entry.scope) && entry.scope.sections.includes(entry.primary) &&
        entry.scope.sections.length === entry.count && entry.labels.length === entry.count ? entry.scope : undefined;
      return [[key, { count: entry.count, labels: entry.labels, primary: entry.primary,
        scope, selectors: Array.isArray(entry.selectors) ? entry.selectors.slice(0, 16).filter(isHtmlAreaSelector) : [],
        owners: Array.isArray(entry.owners) ? entry.owners.slice(0, 64).filter(owner => typeof owner === 'string' && /^[a-z][a-z0-9_-]{0,79}$/.test(owner)) : [],
        editableText: entry.editableText, childCount: entry.childCount }]];
    }));
  return {
    editableText,
    repeatedAreas: groups,
    neighborhood: nearbyAreas,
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
