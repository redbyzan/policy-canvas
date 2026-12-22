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
} as const satisfies Record<string, string>;

export interface DesignEditRule {
  frameId: string;
  component: string;
  domId?: string;
  selector?: string;
  label: string;
  property: 'margin-block-end' | 'padding-inline' | 'padding-block' | 'padding-block-start' | 'gap' | 'border-radius' | 'html-area';
  baseline: string | 0;
  baselinePx?: number;
  automatic?: true;
  spacing: Record<string, number>;
}
export interface HtmlAreaChange {
  styles: Record<string, string>;
  text?: string;
  childOrder?: number[];
}
export interface InlineAreaEdit {
  kind: 'inline-edit';
  trigger: string;
  value: string;
  label: string;
  saveOnBlur: boolean;
}
export interface RepeatedAreaScope {
  sections: string[];
  identities: string[];
  path: number[];
  sectionShape: string;
  targetShape: string;
}

export interface RepeatedAreaCandidate {
  count: number;
  labels: string[];
  primary: string;
  selectors: string[];
  owners: string[];
  scope?: RepeatedAreaScope;
  editableText: boolean;
  childCount: number | null;
}

export interface RepeatedAreaChange {
  scope: RepeatedAreaScope;
  primary: string;
  change: HtmlAreaChange;
  primaryFallback?: HtmlAreaChange;
}

export interface HtmlAreaPatch extends HtmlAreaChange {
  repeated?: RepeatedAreaChange[];
  nearby?: Record<string, HtmlAreaChange>;
  interaction?: InlineAreaEdit;
}
export type ScreenEditValue = string | HtmlAreaPatch;

type UnknownRecord = Record<string, unknown>;

export function designEditRule(value: unknown): DesignEditRule | undefined {
  if (!value || typeof value !== 'object') return;
  const { frameId, component, domId, selector, label, property, baseline, spacing } = value as UnknownRecord;
  if (typeof frameId !== 'string' || !frameIdentifier.test(frameId) || typeof component !== 'string' || !id.test(component) ||
      (selector === undefined ? typeof domId !== 'string' || !id.test(domId) || property !== 'margin-block-end' :
        typeof selector !== 'string' || !areaSelector.test(selector) || domId !== undefined) ||
      typeof label !== 'string' || !label.trim() || label.length > 100 ||
      property === 'html-area' || !Object.hasOwn(properties, property as PropertyKey) ||
      !spacing || typeof spacing !== 'object' || Array.isArray(spacing)) return;
  const entries = Object.entries(spacing as Record<string, unknown>);
  if (entries.length < 2 || entries.length > 40 ||
      !entries.every(([name, size]) => tokenName.test(name) && typeof size === 'number' && Number.isFinite(size) && size >= 0 && size <= 160) ||
      !(typeof baseline === 'string' && Object.hasOwn(spacing, baseline) || selector && baseline === 0)) return;
  return {
    frameId, component, ...(selector ? { selector: selector as string } : { domId: domId as string }), label,
    property: property as DesignEditRule['property'], baseline: baseline as DesignEditRule['baseline'],
    spacing: Object.fromEntries(entries) as Record<string, number>,
  };
}

export function designEditRules(value: unknown): DesignEditRule[] {
  const root = designEditRule(value);
  const candidates = (value as UnknownRecord | null | undefined)?.regions;
  const regions = Array.isArray(candidates) ? candidates.slice(0, 40)
    .map((region: UnknownRecord | null | undefined) => designEditRule({ ...region, spacing: region?.spacing ?? root?.spacing }))
    .filter(rule => rule?.selector) : [];
  return [root, ...regions].filter((rule): rule is DesignEditRule => Boolean(rule));
}

export function designPropertyLabel(property: DesignEditRule['property']): string {
  return properties[property];
}

export function designBaselineValue(rule: DesignEditRule): number {
  return rule.baselinePx ?? (rule.baseline === 0 ? 0 : rule.spacing[rule.baseline]!);
}

// The HTML frame builds a selector from one unique ID or a chain of tag positions.
const autoSelector = /^(?:#[a-zA-Z_][a-zA-Z0-9_-]*|[a-zA-Z][a-zA-Z0-9-]*:nth-of-type\([1-9]\d*\))(?: > [a-zA-Z][a-zA-Z0-9-]*:nth-of-type\([1-9]\d*\))*$/;

export function isHtmlAreaSelector(selector: unknown): selector is string {
  return typeof selector === 'string' && selector.length <= 600 && (selector === 'html' || autoSelector.test(selector));
}

export function htmlAreaRule(frameId: string, component: string, label: string, selector: unknown,
  spacing: Record<string, number>): DesignEditRule | undefined {
  if (!isHtmlAreaSelector(selector)) return;
  return { frameId, component, label, selector, property: 'html-area', baseline: 0, spacing, automatic: true };
}

export function autoSectionRule(frameId: string, component: string, label: string, selector: unknown, property: unknown,
  baselinePx: unknown, spacing: Record<string, number>): DesignEditRule | undefined {
  if (typeof selector !== 'string' || selector.length > 600 || !autoSelector.test(selector) ||
      (property !== 'padding-block' && property !== 'padding-block-start') ||
      typeof baselinePx !== 'number' || !Number.isFinite(baselinePx) || baselinePx < 0 || baselinePx > 4096) return;
  return { frameId, component, label, selector, property, baseline: 0, baselinePx, spacing, automatic: true };
}

export function matchesDesignArea(rule: DesignEditRule,
  anchor?: { stableId?: string | null; tagName?: string | null; cssPath?: string }): boolean {
  if (!anchor) return false;
  if (rule.automatic) return anchor.cssPath === rule.selector;
  if (!rule.selector) return anchor.stableId === rule.domId;
  const [, tag, kind, name] = /^([a-z][a-z0-9-]*)?([.#])(.+)$/.exec(rule.selector)!;
  if (tag && anchor.tagName !== tag) return false;
  if (kind === '#') return anchor.stableId === name;
  const segments = anchor.cssPath?.split(' > ').at(-1)?.split(':', 1)[0]!.split('.');
  return !anchor.stableId && Boolean(segments?.slice(1).includes(name!));
}

export function isComposerSpacing(rule: DesignEditRule, value: unknown): value is string {
  return typeof value === 'string' && Object.hasOwn(rule.spacing, value);
}

const cssProperty = /^(?:--)?[a-z][a-z0-9-]{0,79}$/;
const unsafeCss = /[\\;{}<>\x00-\x1f]|\/\*|!\s*important|\b(?:url|src|(?:-webkit-)?image-set|image|expression|attr)\s*\(/i;

export function isAreaChildOrder(order: unknown): order is number[] {
  if (!Array.isArray(order) || order.length < 2 || order.length > 256) return false;
  const indexes: unknown[] = [...order];
  return new Set(indexes).size === order.length &&
    indexes.every(index => typeof index === 'number' && Number.isInteger(index) && index >= 0 && index < order.length);
}

export function isNearbyAreaKey(key: unknown): key is string {
  if (typeof key !== 'string' || !/^[0-3]:(?:\d{1,3}(?:\.\d{1,3}){0,3})?$/.test(key) || key === '0:') return false;
  const [up, path] = key.split(':') as [string, string];
  const indexes = path ? path.split('.') : [];
  return Number(up) + indexes.length <= 6 && indexes.every(index => String(Number(index)) === index && Number(index) < 256);
}

export function isInlineAreaEdit(value: unknown): value is InlineAreaEdit {
  const edit = value as UnknownRecord;
  return Boolean(value && typeof value === 'object' && Object.keys(value).length === 5 &&
    edit.kind === 'inline-edit' && [edit.trigger, edit.value].every(key => key === '0:' || isNearbyAreaKey(key)) &&
    edit.trigger !== edit.value && typeof edit.label === 'string' && edit.label.trim() && edit.label.length <= 120 &&
    typeof edit.saveOnBlur === 'boolean');
}

export function isRepeatedAreaScope(value: unknown): value is RepeatedAreaScope {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { sections, identities, path, sectionShape, targetShape } = value as UnknownRecord;
  const shape = (input: unknown) => typeof input === 'string' && /^\w{1,12}$/.test(input);
  return Object.keys(value).length === 5 &&
    Array.isArray(sections) && sections.length >= 2 && sections.length <= 16 &&
    sections.every(id => typeof id === 'string' && /^[A-Za-z_][A-Za-z0-9_:-]{0,119}$/.test(id)) &&
    new Set(sections).size === sections.length &&
    Array.isArray(identities) && identities.length === sections.length && identities.every(shape) &&
    Array.isArray(path) && path.length <= 6 && path.every(index =>
      Number.isInteger(index) && index >= 0 && index < 256) &&
    shape(sectionShape) && shape(targetShape);
}

function isRepeatedAreaChange(value: unknown): value is RepeatedAreaChange {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { scope, primary, change, primaryFallback } = value as UnknownRecord;
  return Object.keys(value).every(key => ['scope', 'primary', 'change', 'primaryFallback'].includes(key)) && isRepeatedAreaScope(scope) &&
    typeof primary === 'string' && scope.sections.includes(primary) &&
    isHtmlAreaChange(change, false) && (primaryFallback === undefined || isHtmlAreaChange(primaryFallback, false));
}

function isHtmlAreaChange(patch: unknown, allowNearby: boolean): boolean {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return false;
  const change = patch as UnknownRecord;
  if (!Object.keys(change).every(key => key === 'styles' || key === 'text' || key === 'childOrder' || (allowNearby && (key === 'nearby' || key === 'interaction' || key === 'repeated'))) ||
      !change.styles || typeof change.styles !== 'object' || Array.isArray(change.styles)) return false;
  const styles = Object.entries(change.styles as Record<string, unknown>);
  if (change.nearby !== undefined && (!change.nearby || typeof change.nearby !== 'object' || Array.isArray(change.nearby))) return false;
  const nearby = Object.entries((change.nearby ?? {}) as Record<string, unknown>);
  const repeated = change.repeated;
  return (repeated === undefined || Array.isArray(repeated) && repeated.length <= 16 &&
      repeated.every(isRepeatedAreaChange)) &&
    styles.length <= 40 && styles.every(([name, value]) =>
    cssProperty.test(name) && typeof value === 'string' && value === value.trim() &&
    value.length > 0 && value.length <= 240 && !unsafeCss.test(value)) &&
    (change.text === undefined || typeof change.text === 'string' && change.text.length <= 1000) &&
    (change.childOrder === undefined || isAreaChildOrder(change.childOrder)) &&
    (change.interaction === undefined || isInlineAreaEdit(change.interaction)) &&
    nearby.length <= 16 && nearby.every(([key, entry]) => isNearbyAreaKey(key) && isHtmlAreaChange(entry, false)) &&
    (styles.length > 0 || change.text !== undefined || change.childOrder !== undefined || nearby.length > 0 || change.interaction !== undefined || (Array.isArray(repeated) && repeated.length > 0));
}

export function isHtmlAreaPatch(value: unknown): value is HtmlAreaPatch {
  return isHtmlAreaChange(value, true);
}

export function isScreenEditValue(rule: DesignEditRule, value: unknown): value is ScreenEditValue {
  return rule.property === 'html-area' ? isHtmlAreaPatch(value) : isComposerSpacing(rule, value);
}

export function htmlAreaProposalPatch(proposal: { styles: unknown; text: unknown; childOrder?: unknown },
  current: HtmlAreaPatch | undefined, editableText: boolean): HtmlAreaPatch | undefined {
  if (!Array.isArray(proposal.styles) || proposal.styles.length > 24 ||
      (proposal.text !== null && (!editableText || typeof proposal.text !== 'string'))) return;
  const declarations: unknown[] = proposal.styles;
  if (!declarations.every((item): item is { property: string; value: string } => {
    const declaration = item as UnknownRecord;
    return Boolean(item) && Object.keys(declaration).length === 2 &&
      typeof declaration.property === 'string' && typeof declaration.value === 'string';
  }) || new Set(declarations.map(item => item.property)).size !== declarations.length) return;
  const proposed = { styles: Object.fromEntries(declarations.map(({ property, value }) => [property, value.trim()])),
    ...(proposal.text !== null && { text: proposal.text }),
    ...(proposal.childOrder != null && { childOrder: proposal.childOrder }) };
  if (!isHtmlAreaPatch(proposed)) return;
  // A later longhand or shorthand must take precedence over earlier declarations.
  const previousStyles = Object.entries(current?.styles ?? {}).filter(([name]) => !Object.hasOwn(proposed.styles, name));
  const patch = { ...current, ...proposed, styles: Object.fromEntries([...previousStyles, ...Object.entries(proposed.styles)]) };
  return isHtmlAreaPatch(patch) ? patch : undefined;
}

export function composerEditSchema(rule: DesignEditRule): object {
  const html = rule.property === 'html-area';
  return {
    type: 'object', additionalProperties: false, required: ['reply', 'outcome', ...(html ? ['styles', 'text', 'target', 'childOrder', 'interaction'] : ['spacing'])],
    properties: {
      reply: { type: 'string' },
      outcome: { enum: html ? ['design', 'design-and-policy', 'policy', 'clarify', 'answer'] : ['design', 'policy', 'clarify'] },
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

export function cssDesignTokens(css: string): Map<string, string | null> {
  const tokens = new Map<string, string | null>();
  const declarations = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, name, raw] of declarations.matchAll(/(?:^|[;{])\s*(--[a-zA-Z_][\w-]{0,79})\s*:\s*([^;{}]+)(?=[;}]|$)/g)) {
    const value = raw!.trim();
    if (value) tokens.set(name!, tokens.has(name!) && tokens.get(name!) !== value ? null : value);
  }
  return tokens;
}

export function usesDeclaredCssTokens(styles: Record<string, string>, tokens: Map<string, string | null>): boolean {
  return Object.entries(styles).every(([property, value]) =>
    (!property.startsWith('--') || tokens.has(property)) &&
    [...value.matchAll(/\bvar\(\s*(--[\w-]+)/gi)].every(([, name]) => tokens.has(name!)));
}

export function pixelTokens(css: string): Map<string, number | null> {
  const values = new Map<string, number | null>();
  for (const [, name, size] of css.matchAll(/(?:^|[;{])\s*(--[a-z][a-z0-9-]*)\s*:\s*(\d+(?:\.\d+)?)px\s*(?=[;}])/gm)) {
    const number = Number(size);
    values.set(name!, values.has(name!) && values.get(name!) !== number ? null : number);
  }
  return values;
}

// Self-contained: lib/frame.mjs injects this function's toString() into an iframe.
export function areaTranslateParts(value?: string): string[] {
  const parts = value && value !== 'none'
    ? value.match(/(?:[^\s()]|\((?:[^()]|\([^()]*\))*\))+/g) ?? [] : [];
  return [parts[0] ?? '0px', parts[1] ?? '0px', parts[2]].filter((part): part is string => Boolean(part));
}
