const id = /^[a-z][a-z0-9_-]{0,79}$/;
const frameIdentifier = /^(?:[a-z][a-z0-9_-]{0,79}|[a-z0-9-]{1,100})$/;
const tokenName = /^--[a-z][a-z0-9-]{0,79}$/;
const areaSelector = /^(?:[a-z][a-z0-9-]*)?[.#][a-z][a-z0-9_-]{0,79}$/;
const properties = {
  'margin-block-end': '아래 여백',
  'padding-inline': '좌우 안쪽 여백',
  'padding-block': '위아래 안쪽 여백',
  'padding-block-start': '위쪽 안쪽 여백',
  gap: '항목 간격',
  'border-radius': '모서리 반경',
  'html-area': 'HTML 영역',
};

export function designEditRule(value) {
  if (!value || typeof value !== 'object') return;
  const { frameId, component, domId, selector, label, property, baseline, spacing } = value;
  if (typeof frameId !== 'string' || !frameIdentifier.test(frameId) || typeof component !== 'string' || !id.test(component) ||
      (selector === undefined ? typeof domId !== 'string' || !id.test(domId) || property !== 'margin-block-end' :
        typeof selector !== 'string' || !areaSelector.test(selector) || domId !== undefined) ||
      typeof label !== 'string' || !label.trim() || label.length > 100 ||
      property === 'html-area' || !Object.hasOwn(properties, property) ||
      !spacing || typeof spacing !== 'object' || Array.isArray(spacing)) return;
  const entries = Object.entries(spacing);
  if (entries.length < 2 || entries.length > 40 ||
      !entries.every(([name, size]) => tokenName.test(name) && Number.isFinite(size) && size >= 0 && size <= 160) ||
      !(typeof baseline === 'string' && Object.hasOwn(spacing, baseline) || selector && baseline === 0)) return;
  return { frameId, component, ...(selector ? { selector } : { domId }), label, property, baseline, spacing: Object.fromEntries(entries) };
}

export function designEditRules(value) {
  const root = designEditRule(value);
  const regions = Array.isArray(value?.regions) ? value.regions.slice(0, 40)
    .map(region => designEditRule({ ...region, spacing: region?.spacing ?? root?.spacing })).filter(rule => rule?.selector) : [];
  return [root, ...regions].filter(Boolean);
}

export function designPropertyLabel(property) {
  return properties[property];
}

export function designBaselineValue(rule) {
  return rule.baselinePx ?? (rule.baseline === 0 ? 0 : rule.spacing[rule.baseline]);
}

// The HTML frame builds a selector from one unique ID or a chain of tag positions.
const autoSelector = /^(?:#[a-zA-Z_][a-zA-Z0-9_-]*|[a-zA-Z][a-zA-Z0-9-]*:nth-of-type\([1-9]\d*\))(?: > [a-zA-Z][a-zA-Z0-9-]*:nth-of-type\([1-9]\d*\))*$/;

export function isHtmlAreaSelector(selector) {
  return typeof selector === 'string' && selector.length <= 600 && (selector === 'html' || autoSelector.test(selector));
}

export function htmlAreaRule(frameId, component, label, selector, spacing) {
  if (!isHtmlAreaSelector(selector)) return;
  return { frameId, component, label, selector, property: 'html-area', baseline: 0, spacing, automatic: true };
}

export function autoSectionRule(frameId, component, label, selector, property, baselinePx, spacing) {
  if (typeof selector !== 'string' || selector.length > 600 || !autoSelector.test(selector) ||
      !['padding-block', 'padding-block-start'].includes(property) ||
      typeof baselinePx !== 'number' || !Number.isFinite(baselinePx) || baselinePx < 0 || baselinePx > 4096) return;
  return { frameId, component, label, selector, property, baseline: 0, baselinePx, spacing, automatic: true };
}

export function matchesDesignArea(rule, anchor) {
  if (!anchor) return false;
  if (rule.automatic) return anchor.cssPath === rule.selector;
  if (!rule.selector) return anchor.stableId === rule.domId;
  const [, tag, kind, name] = /^([a-z][a-z0-9-]*)?([.#])(.+)$/.exec(rule.selector);
  if (tag && anchor.tagName !== tag) return false;
  if (kind === '#') return anchor.stableId === name;
  const segments = anchor.cssPath?.split(' > ').at(-1)?.split(':', 1)[0].split('.');
  return !anchor.stableId && Boolean(segments?.slice(1).includes(name));
}

export function isComposerSpacing(rule, value) {
  return typeof value === 'string' && Object.hasOwn(rule.spacing, value);
}

const cssProperty = /^(?:--)?[a-z][a-z0-9-]{0,79}$/;
const unsafeCss = /[\\;{}<>\x00-\x1f]|\/\*|!\s*important|\b(?:url|src|(?:-webkit-)?image-set|image|expression|attr)\s*\(/i;

export function isAreaChildOrder(order) {
  return Array.isArray(order) && order.length >= 2 && order.length <= 256 &&
    new Set(order).size === order.length && [...order].every(index => Number.isInteger(index) && index >= 0 && index < order.length);
}

export function isNearbyAreaKey(key) {
  if (typeof key !== 'string' || !/^[0-3]:(?:\d{1,3}(?:\.\d{1,3}){0,3})?$/.test(key) || key === '0:') return false;
  const [up, path] = key.split(':');
  const indexes = path ? path.split('.') : [];
  return Number(up) + indexes.length <= 6 && indexes.every(index => String(Number(index)) === index && Number(index) < 256);
}

export function isInlineAreaEdit(value) {
  return Boolean(value && typeof value === 'object' && Object.keys(value).length === 5 &&
    value.kind === 'inline-edit' && [value.trigger, value.value].every(key => key === '0:' || isNearbyAreaKey(key)) &&
    value.trigger !== value.value && typeof value.label === 'string' && value.label.trim() && value.label.length <= 120 &&
    typeof value.saveOnBlur === 'boolean');
}

function isHtmlAreaChange(patch, allowNearby) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch) ||
      !Object.keys(patch).every(key => key === 'styles' || key === 'text' || key === 'childOrder' || (allowNearby && (key === 'nearby' || key === 'interaction'))) ||
      !patch.styles || typeof patch.styles !== 'object' || Array.isArray(patch.styles)) return false;
  const styles = Object.entries(patch.styles);
  if (patch.nearby !== undefined && (!patch.nearby || typeof patch.nearby !== 'object' || Array.isArray(patch.nearby))) return false;
  const nearby = Object.entries(patch.nearby ?? {});
  return styles.length <= 40 && styles.every(([name, value]) =>
    cssProperty.test(name) && typeof value === 'string' && value === value.trim() &&
    value.length > 0 && value.length <= 240 && !unsafeCss.test(value)) &&
    (patch.text === undefined || typeof patch.text === 'string' && patch.text.length <= 1000) &&
    (patch.childOrder === undefined || isAreaChildOrder(patch.childOrder)) &&
    (patch.interaction === undefined || isInlineAreaEdit(patch.interaction)) &&
    nearby.length <= 16 && nearby.every(([key, change]) => isNearbyAreaKey(key) && isHtmlAreaChange(change, false)) &&
    (styles.length > 0 || patch.text !== undefined || patch.childOrder !== undefined || nearby.length > 0 || patch.interaction !== undefined);
}

export function isHtmlAreaPatch(patch) {
  return isHtmlAreaChange(patch, true);
}

export function isScreenEditValue(rule, value) {
  return rule.property === 'html-area' ? isHtmlAreaPatch(value) : isComposerSpacing(rule, value);
}

export function htmlAreaProposalPatch(proposal, current, editableText) {
  if (!Array.isArray(proposal.styles) || proposal.styles.length > 24 ||
      (proposal.text !== null && (!editableText || typeof proposal.text !== 'string'))) return;
  const declarations = proposal.styles;
  if (declarations.some(item => !item || Object.keys(item).length !== 2 ||
      typeof item.property !== 'string' || typeof item.value !== 'string') ||
      new Set(declarations.map(item => item.property)).size !== declarations.length) return;
  const proposed = { styles: Object.fromEntries(declarations.map(({ property, value }) => [property, value.trim()])),
    ...(proposal.text !== null && { text: proposal.text }),
    ...(proposal.childOrder != null && { childOrder: proposal.childOrder }) };
  if (!isHtmlAreaPatch(proposed)) return;
  // A later longhand or shorthand must take precedence over earlier declarations.
  const previousStyles = Object.entries(current?.styles ?? {}).filter(([name]) => !Object.hasOwn(proposed.styles, name));
  const patch = { ...current, ...proposed, styles: Object.fromEntries([...previousStyles, ...Object.entries(proposed.styles)]) };
  return isHtmlAreaPatch(patch) ? patch : undefined;
}

export function composerEditSchema(rule) {
  const html = rule.property === 'html-area';
  return {
    type: 'object', additionalProperties: false, required: ['reply', 'outcome', ...(html ? ['styles', 'text', 'target', 'childOrder', 'interaction'] : ['spacing'])],
    properties: {
      reply: { type: 'string' },
      outcome: { enum: html ? ['design', 'design-and-policy', 'policy', 'clarify'] : ['design', 'policy', 'clarify'] },
      ...(html ? {
        styles: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['property', 'value'],
          properties: { property: { type: 'string' }, value: { type: 'string' } } } },
        text: { type: ['string', 'null'] },
        target: { type: ['string', 'null'] },
        childOrder: { type: ['array', 'null'], items: { type: 'integer' } },
        interaction: { anyOf: [
          { type: 'null' },
          { type: 'object', additionalProperties: false, required: ['kind'],
            properties: { kind: { enum: ['remove'] } } },
          { type: 'object', additionalProperties: false, required: ['kind', 'trigger', 'value', 'label', 'saveOnBlur'],
            properties: { kind: { enum: ['inline-edit'] }, trigger: { type: 'string' }, value: { type: 'string' },
              label: { type: 'string' }, saveOnBlur: { type: 'boolean' } } },
        ] },
      } : { spacing: { enum: [...Object.keys(rule.spacing), null] } }),
    },
  };
}

export function cssDesignTokens(css) {
  const tokens = new Map();
  const declarations = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, name, raw] of declarations.matchAll(/(?:^|[;{])\s*(--[a-zA-Z_][\w-]{0,79})\s*:\s*([^;{}]+)(?=[;}]|$)/g)) {
    const value = raw.trim();
    if (value) tokens.set(name, tokens.has(name) && tokens.get(name) !== value ? null : value);
  }
  return tokens;
}

export function usesDeclaredCssTokens(styles, tokens) {
  return Object.entries(styles).every(([property, value]) =>
    (!property.startsWith('--') || tokens.has(property)) &&
    [...value.matchAll(/\bvar\(\s*(--[\w-]+)/gi)].every(([, name]) => tokens.has(name)));
}

export function pixelTokens(css) {
  const values = new Map();
  for (const [, name, size] of css.matchAll(/(?:^|[;{])\s*(--[a-z][a-z0-9-]*)\s*:\s*(\d+(?:\.\d+)?)px\s*(?=[;}])/gm)) {
    const number = Number(size);
    values.set(name, values.has(name) && values.get(name) !== number ? null : number);
  }
  return values;
}

export function areaTranslateParts(value) {
  const parts = value && value !== 'none'
    ? value.match(/(?:[^\s()]|\((?:[^()]|\([^()]*\))*\))+/g) ?? [] : [];
  return [parts[0] ?? '0px', parts[1] ?? '0px', parts[2]].filter(Boolean);
}
