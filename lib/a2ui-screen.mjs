// Opt-in A2UI v1.0 screen authoring: one createSurface message, rendered statically by the server.
// Scope: no other messages, actions, events, executable code or external requests. Bindings only resolve
// `{"@path":"/values/N"}` against the initial dataModel, once, at render time.
import { z } from 'zod';

export const a2uiProtocol = 'a2ui-1.0';
export const a2uiCatalogId = 'urn:policy-canvas:screen:1';
export const a2uiLimits = { components: 40, depth: 4, children: 8, texts: 12, sections: 6, values: 12 };

const id = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/);
const registeredId = z.string().regex(/^[a-z][a-z0-9-]{0,59}$/);
const token = z.string().regex(/^--[a-z][a-z0-9-]{0,59}$/);
const line = max => z.preprocess(value => typeof value === 'string' ? value.replace(/[^\S\r\n]*[\t\r\n]+[^\S\r\n]*/g, ' ') : value,
  z.string().trim().min(1).max(max).regex(/^[^\u0000-\u001f]+$/u));
const pathPattern = /^\/values\/(0|[1-9]\d{0,1})$/;
const binding = z.strictObject({ '@path': z.string().regex(pathPattern) });

const container = kind => z.strictObject({
  id, component: z.literal(kind), children: z.array(id).min(1).max(a2uiLimits.children),
});
const componentSchema = z.discriminatedUnion('component', [
  container('Column'), container('Row'),
  z.strictObject({ id, component: z.literal('Text'), text: z.union([line(220), binding]) }),
  z.strictObject({
    id, component: z.literal('CanvasSection'), componentId: registeredId, title: line(90), text: line(440).nullable(),
    items: z.array(z.strictObject({ label: line(100), value: line(220) })).max(10), spacing: token,
  }),
]);
const surfaceSchema = z.strictObject({
  version: z.literal('1.0'),
  createSurface: z.strictObject({
    surfaceId: id, catalogId: z.literal(a2uiCatalogId),
    components: z.array(componentSchema).min(1).max(a2uiLimits.components),
    dataModel: z.strictObject({ values: z.array(line(220)).max(a2uiLimits.values) }),
  }),
});

const fail = () => { throw new Error('A2UI 화면 구성(그래프, 컴포넌트, 간격, 바인딩)을 확인해 주세요.'); };

function resolveText(text, values) {
  if (typeof text === 'string') return text;
  const index = Number(text['@path'].slice('/values/'.length));
  if (index >= values.length) fail();
  return values[index];
}

// Validates a message and returns the resolved nested tree used by the renderer.
export function openA2uiSurface(value, catalog) {
  const parsed = surfaceSchema.safeParse(value);
  if (!parsed.success) fail();
  const { components, dataModel } = parsed.data.createSurface;
  const byId = new Map(components.map(component => [component.id, component]));
  if (byId.size !== components.length || !byId.has('root')) fail();
  const root = byId.get('root');
  if (root.component !== 'Column' && root.component !== 'Row') fail();
  const allowed = { Column: catalog.layouts.includes('stack'), Row: catalog.layouts.includes('columns') };
  const claimed = new Set(['root']);
  let texts = 0;
  let sections = 0;
  const build = (component, depth) => {
    if (depth > a2uiLimits.depth) fail();
    if (component.component === 'Text') {
      if (++texts > a2uiLimits.texts) fail();
      return { type: 'text', id: component.id, text: resolveText(component.text, dataModel.values) };
    }
    if (component.component === 'CanvasSection') {
      const registered = catalog.components.find(item => item.id === component.componentId);
      const properties = registered?.kind === 'properties';
      if (!registered || !Object.hasOwn(catalog.spacing, component.spacing) || ++sections > a2uiLimits.sections ||
          (properties ? component.items.length === 0 || component.text !== null : !component.text || component.items.length > 0)) fail();
      return { type: 'section', id: component.id, kind: registered.kind, title: component.title, text: component.text,
        items: component.items, spacing: component.spacing };
    }
    if (!allowed[component.component]) fail();
    const children = component.children.map(childId => {
      const child = byId.get(childId);
      if (!child || claimed.has(childId)) fail();
      claimed.add(childId);
      return build(child, depth + 1);
    });
    return { type: component.component === 'Row' ? 'row' : 'column', id: component.id, children };
  };
  const tree = build(root, 1);
  if (claimed.size !== components.length || sections === 0) fail();
  return { message: parsed.data, tree };
}

export function normalizeA2uiSurface(value, catalog) { return openA2uiSurface(value, catalog).message; }

// Model-facing JSON Schema: every object property required, no open dictionaries, anyOf for component variants.
export function a2uiSurfaceJsonSchema(catalog) {
  const obj = properties => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
  const only = value => ({ type: 'string', enum: [value] });
  const string = { type: 'string' };
  const container = kind => obj({ id: string, component: only(kind), children: { type: 'array', items: string } });
  const variants = [
    ...(catalog.layouts.includes('stack') ? [container('Column')] : []),
    ...(catalog.layouts.includes('columns') ? [container('Row')] : []),
    obj({ id: string, component: only('Text'), text: { anyOf: [string, obj({ '@path': string })] } }),
    obj({ id: string, component: only('CanvasSection'),
      componentId: { type: 'string', enum: catalog.components.map(component => component.id) },
      title: string, text: { type: ['string', 'null'] },
      items: { type: 'array', items: obj({ label: string, value: string }) },
      spacing: { type: 'string', enum: Object.keys(catalog.spacing) } }),
  ];
  return obj({ version: only('1.0'), createSurface: obj({
    surfaceId: string, catalogId: only(a2uiCatalogId),
    components: { type: 'array', items: { anyOf: variants } },
    dataModel: obj({ values: { type: 'array', items: string } }),
  }) });
}

export const a2uiScreenInstructions = [
  '이 프로젝트는 A2UI v1.0 화면 작성을 사용합니다. 화면을 만들 때 screen.surface에 createSurface 메시지 하나를 반환하세요.',
  'version은 "1.0", catalogId는 "' + a2uiCatalogId + '"입니다. components는 평면 목록이며 id가 "root"인 Column 또는 Row 하나가 트리의 뿌리입니다. 자식은 children의 컴포넌트 id로만 참조하고, 모든 컴포넌트는 root에서 정확히 한 번 연결돼야 합니다.',
  '컴포넌트: Column(stack을 허용할 때 세로 배치), Row(columns를 허용할 때 가로 배치), Text, CanvasSection. 편집할 수 있게 CanvasSection을 최소 하나 포함하고, componentId, title, text, items, spacing에는 등록 컴포넌트와 간격 토큰을 사용하세요.',
  'Text의 text는 220자 이내의 평문이거나 {"@path":"/values/0"} 형태의 바인딩입니다. 바인딩은 dataModel.values 문자열 배열의 존재하는 인덱스만 가리킵니다.',
  'id는 영문 소문자로 시작하고 소문자·숫자·하이픈을 40자까지 쓸 수 있습니다. 최대 40개 컴포넌트, 깊이 4, 컨테이너당 자식 8개, Text 12개, CanvasSection 6개, values 12개까지입니다.',
  '액션, 이벤트, 다른 A2UI 메시지를 작성하지 마세요.',
].join('\n');
