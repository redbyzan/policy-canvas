import { areaTranslateParts, type HtmlAreaPatch } from '../../../../../lib/composer-edit.mjs';
import type { ManualAreaPatch } from './manual.tsx';

type AreaMetrics = {
  computed?: Record<string, string>;
  size?: Partial<Record<'width' | 'height', number>>;
  childCount?: number;
  directText?: string;
  parentDisplay?: string;
  colorTokens?: Record<string, string>;
  reorderable?: boolean;
};
type AreaContext = AreaMetrics & { editableText?: boolean; tokens?: Record<string, string> };
type ManualViewInput = {
  context: AreaContext;
  metrics?: AreaMetrics;
  patch?: HtmlAreaPatch;
  spacing: Record<string, number>;
  locked: boolean;
  resizable: boolean;
};

function areaColor(applied: string | undefined, computed: string, tokens: Record<string, string>, originalTokens?: string) {
  const value = /^#[0-9a-f]{6}$/i.test(applied ?? '') ? applied : computed;
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(value ?? '');
  const hex = rgb ? '#' + rgb.slice(1).map(channel => Number(channel).toString(16).padStart(2, '0')).join('') : value;
  const token = applied === undefined ? originalTokens : /^var\(\s*(--[\w-]+)\s*(?:,|\))/.exec(applied)?.[1];
  const options = Object.keys(tokens).filter(key => CSS.supports('color', tokens[key]) &&
    !/^(?:inherit|initial|unset|revert(?:-layer)?|currentcolor|var\()/i.test(tokens[key]));
  if (token && !options.includes(token)) options.unshift(token);
  return {
    value: /^#[0-9a-f]{6}$/i.test(hex ?? '') ? hex : undefined,
    colorTokens: { options, selected: token ?? '' },
  };
}

export function manualAreaView({ context, metrics, patch, spacing, locked, resizable }: ManualViewInput): ManualAreaPatch {
  const { computed = {}, size = {}, childCount = 0, directText, parentDisplay } = metrics ?? context;
  const styles = patch?.styles ?? {};
  const display = styles.display ?? computed.display;
  const flex = /^(inline-)?flex$/.test(display);
  const grid = /^(inline-)?grid$/.test(display);
  const direction = styles['flex-direction'] ?? computed['flex-direction'];
  const wraps = (styles['flex-wrap'] ?? computed['flex-wrap'])?.startsWith('wrap');
  const fontSize = parseFloat(computed['font-size']);
  const weight = computed['font-weight'];
  const textAlign = computed['text-align'];
  const align = (styles['align-items'] ?? computed['align-items'])?.replace(/^flex-/, '');
  const distribution = (styles['justify-content'] ?? computed['justify-content'])?.replace(/^flex-/, '');
  const self = computed['align-self']?.replace(/^flex-/, '');
  const borderStyle = computed['border-top-style'];
  const values: NonNullable<ManualAreaPatch['values']> = {
    text: patch?.text ?? directText ?? '',
    'font-size': Number.isFinite(fontSize) ? Math.round(fontSize) : '',
    'font-weight': ['400', '500', '600', '700'].includes(weight) ? weight : '',
    'text-align': ['start', 'center', 'end'].includes(textAlign) ? textAlign : '',
    align: ['start', 'end', 'center', 'stretch'].includes(align) ? align : 'normal',
    distribution: ['start', 'center', 'end', 'space-between'].includes(distribution) ? distribution : 'normal',
    'align-self': ['start', 'center', 'end', 'stretch'].includes(self) ? self : 'auto',
    'border-style': ['none', 'solid', 'dashed', 'dotted', 'double'].includes(borderStyle) ? borderStyle : '',
  };
  const autoOptionHidden: NonNullable<ManualAreaPatch['autoOptionHidden']> = {};
  for (const name of ['width', 'height'] as const) {
    const value = styles[name];
    const mode = /^(fit-content|100%)$/.test(value) ? value : /^\d+(\.\d+)?px$/.test(value) ? 'fixed' : '';
    const pixels = parseFloat(mode === 'fixed' ? value : computed[name]);
    autoOptionHidden[name] = Boolean(mode);
    values[name] = mode;
    values[`${name}-px`] = Math.round(Number.isFinite(pixels) ? pixels : size[name] ?? 0) || '';
  }

  const originalTokens = metrics?.colorTokens ?? context.colorTokens;
  let background;
  let borderColor;
  for (const [name, value] of Object.entries(styles)) {
    if (name === 'background-color' || name === 'background') background = value;
    if (['border-color', 'border-top-color', 'border', 'border-top'].includes(name)) {
      borderColor = name.endsWith('color') ? value : value.match(/(?:^|\s)(var\(\s*--[\w-]+(?:\s*,[^()]*)?\s*\))$/)?.[1] ?? value;
    }
  }
  const colors: NonNullable<ManualAreaPatch['colors']> = {};
  for (const [name, applied, measured] of [
    ['background', background, 'background-color'], ['foreground', styles.color, 'color'],
    ['border-color', borderColor, 'border-top-color'],
  ] as const) {
    const result = areaColor(applied, computed[measured], context.tokens ?? {}, originalTokens?.[measured]);
    if (result.value !== undefined) values[name] = result.value;
    colors[name] = result.colorTokens;
  }
  for (const name of ['gap', 'padding-inline', 'padding-block', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'border-radius', 'border-width'] as const) {
    const value = computed[name === 'border-width' ? 'border-top-width' : name];
    values[name] = /^\d+(\.\d+)?px$/.test(value) ? Math.round(parseFloat(value)) : value === 'normal' ? 0 : '';
  }
  const gaps = [...new Set(Object.values(spacing))].sort((a, b) => a - b);
  const offset = areaTranslateParts(styles.translate ?? computed.translate);
  const placeholders: NonNullable<ManualAreaPatch['placeholders']> = {};
  for (const [index, axis] of (['x', 'y'] as const).entries()) {
    const pixels = /^-?\d+(\.\d+)?px$/.test(offset[index]);
    values[`move-${axis}`] = pixels ? parseFloat(offset[index]) : '';
    placeholders[axis] = pixels ? '' : offset[index];
  }
  for (const name of ['left', 'top'] as const) {
    values[name] = /^-?\d+(\.\d+)?px$/.test(computed[name]) ? Math.round(parseFloat(computed[name])) : '';
  }
  return {
    visible: true, locked, values, colors, autoOptionHidden, placeholders, gaps,
    direction, wrap: Boolean(wraps),
    alignLabel: grid ? '세로 정렬' : direction?.startsWith('column') ? '가로 정렬' : '세로 정렬',
    distributionLabel: flex && direction?.startsWith('column') ? '세로로 모으기' : '가로로 모으기',
    hidden: {
      'text-field': !context.editableText,
      'resize-hint': !resizable,
      position: !resizable,
      'pinned-position': !['absolute', 'fixed'].includes(computed.position),
      'align-self-field': !/^(inline-)?(flex|grid)$/.test(parentDisplay ?? ''),
      layout: !childCount || (!flex && !grid && /^(table|contents|none|ruby)/.test(display)),
      enable: flex || grid,
      'layout-fields': !flex && !grid,
      'reorder-hint': !metrics?.reorderable || locked,
      direction: !flex,
      'wrap-field': !flex || direction !== 'row',
    },
  };
}
