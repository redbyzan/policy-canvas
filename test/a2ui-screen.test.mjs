import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeScreenSpec, openScreenCatalog, renderAuthoredScreen, screenInstructionsFor } from '../lib/screen-authoring.mjs';
import { a2uiSurfaceJsonSchema } from '../lib/a2ui-screen.mjs';

const colors = { canvas: '--canvas', surface: '--surface', border: '--border', ink: '--ink', muted: '--muted', accent: '--accent' };
const css = ':root{' + Object.values(colors).map(token => token + ':#123').join(';') + '}';
const design = { id: 'f', label: 't', version: '1' };
const base = { version: 1, layouts: ['stack', 'columns'], colors, spacing: { '--space-3': 12, '--space-4': 16 },
  components: [{ id: 'properties', label: 'x', kind: 'properties' }, { id: 'note', label: 'n', kind: 'status' }] };
const open = extra => openScreenCatalog(JSON.stringify({ ...base, ...extra }), css, design);
const a2ui = open({ authoringProtocol: 'a2ui-1.0' });
const section = (id, extra) => ({ id, component: 'CanvasSection', componentId: 'note', title: id, text: '본문', items: [], spacing: '--space-3', ...extra });
const surface = (components, values = ['값']) => ({ title: '제목', summary: '설명', policy: null, surface: { version: '1.0',
  createSurface: { surfaceId: 'application', catalogId: 'urn:policy-canvas:screen:1', components, dataModel: { values } } } });
const root = (...children) => ({ id: 'root', component: 'Column', children });
const text = (id, value = { '@path': '/values/0' }) => ({ id, component: 'Text', text: value });

test('legacy catalogs keep their digest and HTML bytes', () => {
  const legacy = open({});
  assert.equal(legacy.authoringProtocol, undefined);
  assert.equal(legacy.digest, 'b0ef1b88d20d28c2c823718f2ffa4ab774a2e31afe558145cbe8f0e3d6bf892f');
  const spec = normalizeScreenSpec({ title: '제목', summary: '설명', layout: 'columns', policy: null, sections: [
    { componentId: 'properties', title: 'a', text: null, items: [{ label: 'l', value: 'v' }], spacing: '--space-4' },
    { componentId: 'note', title: 'b', text: '본문', items: [], spacing: '--space-3' }] }, legacy);
  assert.equal(renderAuthoredScreen(spec, legacy).sha256, '9710756b745a527a0124699641601d7318316977d4a401b9f03f93324bb7e0ff');
  assert.notEqual(legacy.digest, a2ui.digest);
});

test('A2UI surfaces render nested, escaped, bound content with CSS-safe section ids', () => {
  const spec = normalizeScreenSpec(surface([root('s', 'r'), section('s'), { id: 'r', component: 'Row', children: ['t', 'u'] },
    text('t'), text('u', '<i>x</i>')]), a2ui);
  const { html, regions } = renderAuthoredScreen(spec, a2ui);
  assert.match(html, /<section id="a2ui-s" class="status">.*<div class="a2ui-row"><p class="a2ui-text">값<\/p><p class="a2ui-text">&lt;i&gt;x&lt;\/i&gt;<\/p>/);
  assert.deepEqual(regions.map(region => region.selector), ['#a2ui-s']);
});

test('A2UI rejects invalid graphs, tokens, catalogs, depth and bindings', () => {
  const bad = (components, values) => assert.throws(() => normalizeScreenSpec(surface(components, values), a2ui));
  const validSection = section('details');
  for (const path of ['/values/1', '/values/01', '/other/0', 0]) {
    bad([root('details', 't'), validSection, text('t', { '@path': path })]);
  }
  bad([root('details', 't'), validSection, text('t')], [42]);
  bad([root('details', 't', 't'), validSection, text('t')]);
  bad([root('details', 't'), validSection, text('t'), text('orphan')]);
  bad([root('details', 't'), validSection, text('t'), text('t')]);
  bad([root('details', 'missing'), validSection]);
  bad([root('details', 'a'), validSection, { id: 'a', component: 'Column', children: ['root'] }]);
  bad([root('details', 'a'), validSection, { id: 'a', component: 'Column', children: ['a'] }]);
  bad([root('s'), section('s', { spacing: '--nope' })]);
  bad([root('s'), section('s', { componentId: 'missing' })]);
  bad([root('s'), section('s', { text: null })]);
  bad([root('t'), text('t')]); // At least one section must support Canvas editing.
  bad([root('details', 'a'), validSection, { id: 'a', component: 'Column', children: ['b'] },
    { id: 'b', component: 'Column', children: ['c'] }, { id: 'c', component: 'Column', children: ['t'] }, text('t')]);
  bad([text('root'), validSection]);

  const wrongCatalog = surface([root('details'), validSection]);
  wrongCatalog.surface.createSurface.catalogId = 'urn:other';
  assert.throws(() => normalizeScreenSpec(wrongCatalog, a2ui));

  const stackOnly = open({ authoringProtocol: 'a2ui-1.0', layouts: ['stack'] });
  assert.throws(() => normalizeScreenSpec(surface([root('r'), { id: 'r', component: 'Row', children: ['details'] }, validSection]), stackOnly));
  assert.equal(JSON.stringify(a2uiSurfaceJsonSchema(stackOnly)).includes('"Row"'), false);
});

test('the A2UI prompt describes its own output format', () => {
  assert.match(screenInstructionsFor(a2ui), /screen\.surface에 createSurface/);
  assert.doesNotMatch(screenInstructionsFor(a2ui), /screen에는 .* layout/);
  assert.doesNotMatch(screenInstructionsFor(open({})), /createSurface/);
});

test('A2UI model schema is strict at every object level', () => {
  const walk = node => {
    if (node && typeof node === 'object') {
      if (node.type === 'object') {
        assert.equal(node.additionalProperties, false);
        assert.deepEqual([...node.required].sort(), Object.keys(node.properties).sort());
      }
      Object.values(node).forEach(walk);
    }
  };
  walk(a2uiSurfaceJsonSchema(a2ui));
});
