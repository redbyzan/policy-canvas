const id = /^[a-z][a-z0-9_-]{0,79}$/;
const tokenName = /^--[a-z][a-z0-9-]{0,79}$/;
const areaSelector = /^(?:[a-z][a-z0-9-]*)?[.#][a-z][a-z0-9_-]{0,79}$/;
const properties = {
  'margin-block-end': '아래 여백',
  'padding-inline': '좌우 안쪽 여백',
  'padding-block': '위아래 안쪽 여백',
  gap: '항목 간격',
  'border-radius': '모서리 반경',
};

export function designEditRule(value) {
  if (!value || typeof value !== 'object') return;
  const { frameId, component, domId, selector, label, property, baseline, spacing } = value;
  if (![frameId, component].every(name => typeof name === 'string' && id.test(name)) ||
      (selector === undefined ? typeof domId !== 'string' || !id.test(domId) || property !== 'margin-block-end' :
        typeof selector !== 'string' || !areaSelector.test(selector) || domId !== undefined) ||
      typeof label !== 'string' || !label.trim() || label.length > 100 || !Object.hasOwn(properties, property) ||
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
  return rule.baseline === 0 ? 0 : rule.spacing[rule.baseline];
}

export function matchesDesignArea(rule, anchor) {
  if (!anchor) return false;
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

export function composerEditSchema(rule) {
  return {
    type: 'object', additionalProperties: false, required: ['reply', 'spacing'],
    properties: {
      reply: { type: 'string' },
      spacing: { enum: [...Object.keys(rule.spacing), null] },
    },
  };
}

export function pixelTokens(css) {
  const values = new Map();
  for (const [, name, size] of css.matchAll(/(?:^|[;{])\s*(--[a-z][a-z0-9-]*)\s*:\s*(\d+(?:\.\d+)?)px\s*(?=[;}])/gm)) {
    const number = Number(size);
    values.set(name, values.has(name) && values.get(name) !== number ? null : number);
  }
  return values;
}
