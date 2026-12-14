import { z } from 'zod';
import { askFirstGuidance, gherkinWritingGuidance } from './gherkin-writing-guidance.mjs';
import { hash, documentFields } from './policy.mjs';
import { renderWorkflowForm } from './conversation-workflow.mjs';
import { a2uiCatalogId, a2uiLimits, a2uiProtocol, a2uiScreenInstructions, normalizeA2uiSurface, openA2uiSurface } from './a2ui-screen.mjs';

const id = z.string().regex(/^[a-z][a-z0-9-]{0,59}$/);
const token = z.string().regex(/^--[a-z][a-z0-9-]{0,59}$/);
const layout = z.enum(['stack', 'columns']);
const colorRoles = ['canvas', 'surface', 'border', 'ink', 'muted', 'accent'];
const componentTypes = ['text', 'properties', 'status', 'disclosure'];
const catalogSchema = z.strictObject({
  version: z.literal(1), authoringProtocol: z.literal(a2uiProtocol).optional(),
  layouts: z.array(layout).min(1).max(2),
  colors: z.strictObject(Object.fromEntries(colorRoles.map(role => [role, token]))),
  spacing: z.record(token, z.number().int().min(0).max(64)),
  components: z.array(z.strictObject({
    id, label: z.string().trim().min(1).max(80), kind: z.enum(componentTypes),
  })).min(1).max(24),
});

export function openScreenCatalog(source, designCss, design) {
  const catalog = catalogSchema.parse(JSON.parse(source));
  const sizes = Object.values(catalog.spacing);
  if (sizes.length < 2 || sizes.length > 12 || new Set(sizes).size !== sizes.length ||
      new Set(catalog.components.map(component => component.id)).size !== catalog.components.length) {
    throw new Error('화면 조합에 사용할 고유 컴포넌트와 간격 토큰을 확인해 주세요.');
  }
  const properties = new Map([...designCss.matchAll(/(?:^|[;{])\s*(--[a-z][a-z0-9-]*)\s*:\s*(#[\da-f]{3,8})\s*(?=[;}])/gi)]
    .filter(([, , value]) => [4, 5, 7, 9].includes(value.length)).map(([, name, value]) => [name, value]));
  const palette = Object.fromEntries(Object.entries(catalog.colors).map(([role, name]) => [role, properties.get(name)]));
  if (Object.values(palette).some(value => !value)) throw new Error('프로젝트 디자인 시스템에서 화면 색상 토큰을 읽지 못했습니다.');
  return { ...catalog, palette, design, digest: hash(JSON.stringify([design, catalog, palette])) };
}

const line = max => z.string().trim().min(1).max(max).regex(/^[^\u0000-\u001f]+$/u);
const screenLine = max => z.preprocess(value => typeof value === 'string' ? value.replace(/[^\S\r\n]*[\t\r\n]+[^\S\r\n]*/g, ' ') : value, line(max));
const row = z.strictObject({ label: screenLine(100), value: screenLine(220) });
const sectionSchema = z.strictObject({
  componentId: id, title: screenLine(90), text: screenLine(440).nullable(), items: z.array(row).max(10), spacing: token,
});
const specSchema = z.strictObject({
  title: screenLine(90), summary: screenLine(220), layout, sections: z.array(sectionSchema).min(1).max(6),
  policy: z.strictObject(Object.fromEntries(documentFields.map(field => [field, screenLine(280)]))).nullable(),
});
const manualScreenSchema = z.strictObject({
  title: line(90), summary: line(220),
  sections: z.array(z.strictObject({ title: line(90), content: line(220) })).min(1).max(6),
});

const a2uiScreenSchema = z.strictObject({
  title: screenLine(90), summary: screenLine(220), surface: z.unknown(),
  policy: specSchema.shape.policy,
});

export function manualScreenSpec(value, catalog) {
  const input = manualScreenSchema.safeParse(value);
  if (!input.success) throw new Error('화면 이름, 설명과 각 섹션의 제목·내용을 확인해 주세요.');
  const component = catalog.components.find(item => item.kind === 'text') ?? catalog.components[0];
  const spacing = Object.entries(catalog.spacing).sort((a, b) => Math.abs(a[1] - 16) - Math.abs(b[1] - 16))[0][0];
  const { title, summary, sections } = input.data;
  const properties = component.kind === 'properties';
  return normalizeLegacyScreenSpec({ title, summary, layout: catalog.layouts.includes('stack') ? 'stack' : catalog.layouts[0], policy: null,
    sections: sections.map(section => ({ componentId: component.id, title: section.title, spacing,
      text: properties ? null : section.content, items: properties ? [{ label: '내용', value: section.content }] : [] })),
  }, catalog);
}

export function normalizeScreenSpec(value, catalog) {
  if (catalog.authoringProtocol !== a2uiProtocol) return normalizeLegacyScreenSpec(value, catalog);
  const { title, summary, surface, policy } = a2uiScreenSchema.parse(value);
  return { title, summary, policy, surface: normalizeA2uiSurface(surface, catalog) };
}

function normalizeLegacyScreenSpec(value, catalog) {
  const spec = specSchema.parse(value);
  if (!catalog.layouts.includes(spec.layout)) throw new Error('프로젝트 디자인 시스템에서 지원하는 레이아웃을 확인해 주세요.');
  for (const section of spec.sections) {
    const component = catalog.components.find(item => item.id === section.componentId);
    const isProperties = component?.kind === 'properties';
    if (!component || !Object.hasOwn(catalog.spacing, section.spacing) ||
        (isProperties ? section.items.length === 0 : !section.text || section.items.length > 0)) {
      throw new Error('등록된 컴포넌트, 내용과 간격 토큰을 확인해 주세요.');
    }
  }
  return spec;
}

export function screenAuthoringContext(catalog) {
  return {
    ...(catalog.authoringProtocol === a2uiProtocol && { authoringProtocol: a2uiProtocol, a2ui: { catalogId: a2uiCatalogId, limits: a2uiLimits } }),
    design: catalog.design, layouts: catalog.layouts, spacing: catalog.spacing,
    colors: Object.fromEntries(Object.entries(catalog.colors).map(([role, token]) => [role, { token, value: catalog.palette[role] }])),
    components: catalog.components.map(({ id, label, kind }) => ({ id, label, kind })),
  };
}

const screenAuthoringIntent = [
  '사용자가 새 화면을 만들거나 현재 등록 전 화면 시안을 수정해 달라고 요청하면 screen을 반환하세요.',
  '사용자의 요구사항이 불명확하면 필요한 내용을 짧게 질문하고 screen을 null로 두세요.',
];
const legacyComposition = 'screen에는 제공된 디자인 시스템의 layout, componentId, spacing만 사용하세요. 각 섹션을 용도에 맞는 등록 컴포넌트 하나로 구성하세요.';
const screenAuthoringGuidance = [
  'properties 컴포넌트는 items에 라벨과 값을 넣습니다. text, status, disclosure 컴포넌트는 text를 채우고 items는 빈 배열로 반환합니다.',
  '화면 문구는 한 줄 평문으로 작성하세요. 제목은 90자, 설명은 220자, 섹션 본문은 440자, 항목 라벨은 100자, 항목 값은 220자까지입니다.',
  '사용자가 요청하고 동작이 합의된 경우에만 screen.policy에 Gherkin의 제목, 시나리오, 조건, 동작, 결과를 한 줄씩 작성하세요.',
  ...gherkinWritingGuidance,
  askFirstGuidance,
  '화면이 준비되면 reply에서 시안을 확인해 달라고 안내하세요. 화면 등록은 사용자가 캔버스에서 확인합니다.',
  '기존 화면의 설명이나 정책만 요청받으면 screen을 null로 두고 원래 정책 대화 방식을 따르세요.',
  'HTML, CSS, 실행 코드, URL을 작성하지 마세요. 화면 내용의 문구는 그대로 표시되는 평문으로 작성하세요.',
];

export const screenAuthoringInstructions = [...screenAuthoringIntent, legacyComposition, ...screenAuthoringGuidance].join('\n');

export function screenInstructionsFor(catalog) {
  if (catalog.authoringProtocol !== a2uiProtocol) return screenAuthoringInstructions;
  return [...screenAuthoringIntent, a2uiScreenInstructions, ...screenAuthoringGuidance].join('\n');
}

const esc = value => value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

function sectionHtml(kind, domId, section) {
  const content = kind === 'properties'
    ? '<dl>' + section.items.map(item => '<div><dt>' + esc(item.label) + '</dt><dd>' + esc(item.value) + '</dd></div>').join('') + '</dl>'
    : '<p>' + esc(section.text) + '</p>';
  const heading = esc(section.title);
  if (kind === 'disclosure') return '<details open id="' + domId + '"><summary>' + heading + '</summary>' + content + '</details>';
  return '<section id="' + domId + '" class="' + kind + '"><h2>' + heading + '</h2>' + content + '</section>';
}

function pageHtml(title, summary, catalog, regions, body, extraCss) {
  const tokens = [
    ...Object.entries(catalog.palette).map(([key, value]) => '--screen-' + key + ':' + value),
    ...Object.entries(catalog.spacing).map(([name, value]) => name + ':' + value + 'px'),
  ].join(';');
  const spacing = regions.map(region => region.selector + '{padding-block:var(' + region.baseline + ')}').join('');
  const html = '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + esc(title) + '</title><style>:root{' + tokens + '}' +
    '*{box-sizing:border-box}body{margin:0;background:var(--screen-canvas);color:var(--screen-ink);font:15px/1.6 system-ui,sans-serif}' +
    'main{max-width:1040px;margin:auto;padding:clamp(20px,5vw,58px)}header{margin-bottom:22px}' +
    'h1{font-size:clamp(24px,4vw,34px);line-height:1.25;margin:0 0 6px}h2,summary{margin:0;font-size:16px;font-weight:650}' +
    'p{margin:6px 0 0;color:var(--screen-muted);overflow-wrap:anywhere}.sections{display:grid;gap:12px}' +
    '.columns{grid-template-columns:repeat(2,minmax(0,1fr))}.sections>*{background:var(--screen-surface);border:1px solid var(--screen-border);border-radius:8px;padding-inline:16px}' +
    '.status{border-inline-start:3px solid var(--screen-accent)}summary{cursor:pointer}dl{margin:6px 0 0}dl div{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.6fr);gap:12px;padding:6px 0}' +
    'dl div+div{border-top:1px solid var(--screen-border)}dt{color:var(--screen-muted)}dd{margin:0;overflow-wrap:anywhere}' +
    '@media(max-width:600px){.columns{grid-template-columns:1fr}}' + extraCss + spacing +
    '</style></head><body><main><header><h1>' + esc(title) + '</h1><p>' + esc(summary) + '</p></header>' +
    body + '</main></body></html>';
  return html;
}

export function renderAuthoredScreen(spec, catalog) {
  if (spec.form) return renderWorkflowForm(spec.form, catalog);
  if (spec.surface) return renderA2uiScreen(spec, catalog);
  const { title, summary, layout: arrangement } = spec;
  const regions = [];
  const sections = spec.sections.map((section, index) => {
    const { kind } = catalog.components.find(component => component.id === section.componentId);
    const domId = 'section-' + (index + 1);
    regions.push({ component: domId, selector: '#' + domId, label: section.title,
      property: 'padding-block', baseline: section.spacing, spacing: catalog.spacing });
    return sectionHtml(kind, domId, section);
  });
  const body = '<div class="sections ' + arrangement + '">' + sections.join('') + '</div>';
  const html = pageHtml(title, summary, catalog, regions, body, '');
  return { html, sha256: hash(html), regions };
}

// Same markup and base styles as legacy screens; the surface tree only adds nesting containers.
function renderA2uiScreen(spec, catalog) {
  const { tree } = openA2uiSurface(spec.surface, catalog);
  const regions = [];
  const node = item => {
    if (item.type === 'text') return '<p class="a2ui-text">' + esc(item.text) + '</p>';
    if (item.type === 'section') {
      const domId = 'a2ui-' + item.id;
      regions.push({ component: domId, selector: '#' + domId, label: item.title,
        property: 'padding-block', baseline: item.spacing, spacing: catalog.spacing });
      return sectionHtml(item.kind, domId, item);
    }
    return '<div class="a2ui-' + item.type + '">' + item.children.map(node).join('') + '</div>';
  };
  const body = '<div class="a2ui-surface">' + node(tree) + '</div>';
  const css = '.a2ui-column,.a2ui-row{display:grid;gap:12px}.a2ui-row{grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr))}' +
    ':where(.a2ui-surface) :is(section,details){background:var(--screen-surface);border:1px solid var(--screen-border);border-radius:8px;padding-inline:16px}';
  const html = pageHtml(spec.title, spec.summary, catalog, regions, body, css);
  return { html, sha256: hash(html), regions };
}
