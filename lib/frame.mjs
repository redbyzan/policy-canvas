import { areaSource, installAreaOrder } from './frame-area-order.mjs';
import { areaNeighborhood, resolveNearbyArea } from './frame-area-neighborhood.mjs';
import { installFrameCanvasPan } from './frame-canvas-pan.mjs';
import { areaTranslateParts } from './composer-edit.mjs';
import { areaColorTokens } from './frame-color-tokens.mjs';
import { bindAreaDrag } from './frame-drag.mjs';
import { installAreaResize } from './frame-resize.mjs';
import { reviewBridgeSelectionSource } from './review-bridge-selection.mjs';

export const isolatedStorage = `<script>(() => {
  for (const name of ['localStorage', 'sessionStorage']) {
    const values = new Map();
    const storage = {
      get length() { return values.size; },
      getItem(key) { return values.get(String(key)) ?? null; },
      setItem(key, value) { values.set(String(key), String(value)); },
      removeItem(key) { values.delete(String(key)); },
      key(index) { return [...values.keys()][index] ?? null; },
      clear() { values.clear(); },
    };
    Object.defineProperty(window, name, { value: storage });
  }
})();</script>`;

export const canvasZoomBridge = `<script>(() => {
  if (window === parent) return;
  const origin = new URL(location.href).origin;
  (${installFrameCanvasPan.toString()})(origin);
  addEventListener('wheel', event => {
    if (!(event.ctrlKey || event.metaKey) || !event.deltaY || !innerWidth || !innerHeight) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1;
    parent.postMessage({ type: 'policy-canvas:zoom-wheel', deltaY: event.deltaY * unit,
      x: event.clientX / innerWidth, y: event.clientY / innerHeight }, origin);
  }, { capture: true, passive: false });
})();</script>`;

export function frameScript(config) {
  const settings = JSON.stringify(config).replaceAll('<', '\\u003c');
  return `<script>(() => {
    const config = ${settings};
    let sent = false;
    let passed = false;
    let activeConversation;
    let observing = false;
    Object.defineProperty(window, 'unadChat', {
      configurable: true,
      set(bridge) {
        const send = bridge.send.bind(bridge);
        bridge.send = async (session, text, files) => {
          if (session !== 'prototype-chat-a' || text !== config.sample || files?.length) return send(session, text, files);
          const selected = document.querySelector('#history-title')?.textContent?.trim();
          const result = await send(session, text, files);
          if (result?.ok && selected) {
            activeConversation = selected;
            sent = true;
            check();
          }
          return result;
        };
        Object.defineProperty(window, 'unadChat', { configurable: true, writable: true, value: bridge });
      },
    });
    function check() {
      if (!sent || passed || !observing) return;
      if (document.querySelector('#history-title')?.textContent?.trim() !== activeConversation) return;
      const items = [...document.querySelectorAll('#history-messages article[data-role], #followups article[data-role]')];
      const message = items.at(-2)?.querySelector('.live-message-body')?.textContent.trim();
      const answer = items.at(-1)?.querySelector('.live-message-body')?.textContent.trim();
      const complete = document.querySelector('#policy-demo-complete');
      if (items.at(-2)?.dataset.role === 'user' && items.at(-1)?.dataset.role === 'assistant' &&
          message === config.sample && answer?.endsWith(config.expectedAnswer) && complete?.disabled) {
        passed = true;
        parent.postMessage({ type: 'policy-canvas:pass', token: config.token }, '*');
      }
    }
    addEventListener('DOMContentLoaded', () => {
      observing = true;
      new MutationObserver(check).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
      check();
    });
  })();</script>`;
}
function areaTextNode(element) {
  if (element.matches('script, style, noscript, template')) return;
  const nodes = [...element.childNodes].filter(node => node.nodeType === Node.TEXT_NODE);
  const content = nodes.filter(node => node.data.trim());
  if (content.length === 1) return content[0];
  if (!content.length && nodes.length === 1 && !element.childElementCount) return nodes[0];
}

function areaMetrics(element, areaTextNode) {
  const style = getComputedStyle(element);
  const properties = ['display', 'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height', 'box-sizing',
    'margin', 'padding', 'gap', 'position', 'align-items', 'justify-content', 'font-family', 'font-size', 'font-weight',
    'line-height', 'color', 'background-color', 'border', 'border-radius', 'box-shadow', 'text-align', 'fill', 'stroke',
    'flex-direction', 'flex-wrap', 'top', 'left', 'translate', 'align-self', 'padding-inline', 'padding-block',
    'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'border-top-width', 'border-top-style', 'border-top-color'];
  const box = element.getBoundingClientRect();
  return {
    computed: Object.fromEntries(properties.map(name => [name, style.getPropertyValue(name)])),
    directText: areaTextNode(element)?.data.slice(0, 1000),
    childCount: element.childElementCount,
    parentDisplay: element.parentElement ? getComputedStyle(element.parentElement).display : '',
    size: { width: box.width, height: box.height },
  };
}

export function htmlSectionPicker(rules, inspect = false, activeSelector) {
  const config = JSON.stringify(rules.map(({ selector, label }) => ({ selector, label }))).replaceAll('<', '\\u003c');
  return `<style>[data-policy-canvas-pick]{outline:1px dashed var(--pc-region-accent,#7188a5);outline-offset:-2px;cursor:pointer}
    [data-policy-canvas-area]{outline:2px solid var(--pc-region-accent,#7188a5);outline-offset:-2px}</style><script>(() => {
    const rules = ${config};
    const inspect = ${inspect};
    const origin = new URL(location.href).origin;
    const semantic = '[data-section], [data-slide], [data-a2ui-component], header, nav, aside, section, article, form, footer, details,' +
      ' [role="region"], [role="tabpanel"], [role="log"], [role="toolbar"], [role="complementary"]';
    const sections = [semantic, ...rules.map(rule => rule.selector)].join(', ');
    const interactive = 'a[href], button, input, select, textarea, label, summary, [contenteditable], [role="button"], [role="link"]';
    const names = { header: '헤더', nav: '탐색', main: '본문', aside: '사이드 패널', form: '입력 양식', footer: '하단 영역' };
    const areaTextNode = ${areaTextNode.toString()};
    const activeSelector = ${JSON.stringify(activeSelector ?? null).replaceAll('<', '\\u003c')};
    const areaMetrics = ${areaMetrics.toString()};
    const areaNeighborhood = ${areaNeighborhood.toString()};
    const areaColorTokens = ${areaColorTokens.toString()};
    ${reviewBridgeSelectionSource}
    const source = (${areaSource.toString()})();
    let picked;
    let point;
    const clear = () => {
      picked = undefined;
      for (const element of document.querySelectorAll('[data-policy-canvas-area]')) {
        element.removeAttribute('data-policy-canvas-area');
      }
    };

    function elementPath(element) {
      if (!element.isConnected) return;
      if (element === document.documentElement) return 'html';
      const path = [];
      for (let node = element; node && node !== document.documentElement; node = node.parentElement) {
        const id = /^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(node.id) && '#' + node.id;
        if (id && document.querySelectorAll(id).length === 1) {
          path.unshift(id);
          break;
        }
        const index = source.sourceChildren(node.parentElement).filter(sibling => sibling.localName === node.localName).indexOf(node) + 1;
        if (index < 1) return;
        path.unshift(CSS.escape(node.localName) + ':nth-of-type(' + index + ')');
      }
      while (path.length > 1 && path.join(' > ').length > 600) path.shift();
      const selector = path.join(' > ');
      const matches = selector && selector.length <= 600 ? source.find(selector) : [];
      if (matches.length === 1 && matches[0] === element) return selector;
    }

    function pick(event) {
      if (source.consumeDragClick(event)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if (!(event.target instanceof Element) || event.target.closest('[data-policy-canvas-editor-handle]')) return;
      if (!inspect && event.target.closest(interactive)) return;
      const section = event.target.closest(sections);
      selectAtEvent(inspect ? event.target : section?.getClientRects().length ? section : event.target, event);
    }

    function pickViewButton(event) {
      if (event.defaultPrevented || !(event.target instanceof Element)) return;
      const button = event.target.closest(interactive);
      if (button instanceof HTMLButtonElement && (button.type === 'button' || !button.form) &&
          !button.matches(':disabled, [aria-disabled="true"], [popovertarget], [commandfor]')) {
        selectAtEvent(button, event);
      }
    }

    function selectAtEvent(element, event) {
      const cssPath = elementPath(element);
      if (!cssPath || (!inspect && element.matches('html, body')) || !element.getClientRects().length) return;
      if (inspect) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      const box = element.getBoundingClientRect();
      const x = event.detail ? event.clientX : Math.min(innerWidth, Math.max(0, box.left + box.width / 2));
      const y = event.detail ? event.clientY : Math.min(innerHeight, Math.max(0, box.top + box.height / 2));
      select(element, cssPath, { x: x / innerWidth, y: y / innerHeight });
    }

    function select(element, cssPath, position, reviewImportId) {
      const rule = rules.find(item => element.matches(item.selector) && document.querySelectorAll(item.selector).length === 1);
      let bridge;
      try { bridge = globalThis.policyCanvasReviewBridge?.inspect?.(element); }
      catch { /* The registered HTML picker can describe the element on its own. */ }
      const tagName = element.localName;
      const compact = value => value?.replace(/\\s+/g, ' ').trim().slice(0, 120);
      const directText = areaTextNode(element);
      const label = [rule?.label, element.getAttribute('aria-label'), element.getAttribute('data-section'),
        element.getAttribute('placeholder'), element.getAttribute('alt'),
        element.matches(interactive) ? element.textContent : directText?.data,
        element.querySelector(':scope > :is(h1, h2, h3)')?.textContent, Object.hasOwn(names, tagName) && names[tagName],
        element.id, '<' + tagName + '>'].filter(Boolean).map(compact).find(Boolean);
      const described = describeReviewElement(element, cssPath, label);
      const style = getComputedStyle(element);
      const owner = element.closest('[data-a2ui-component], [data-ui-component], [data-component-id], [data-component]');
      const component = {
        id: owner?.getAttribute('data-a2ui-component') ?? owner?.getAttribute('data-ui-component') ??
          owner?.getAttribute('data-component-id') ?? owner?.getAttribute('data-component'),
        variant: element.getAttribute('data-variant') ?? owner?.getAttribute('data-variant'),
        classes: [...element.classList].slice(0, 12),
      };
      const tokens = Object.fromEntries(Array.from(style).filter(name => name.startsWith('--') && !name.startsWith('--pc-trace-')).slice(0, 160)
        .map(name => [name, style.getPropertyValue(name).trim()]).filter(([, value]) => value && value.length <= 180));
      clear();
      picked = element;
      point = position;
      element.setAttribute('data-policy-canvas-area', '');
      parent.postMessage({ type: 'policy-canvas:area', label, reviewImportId,
        htmlContext: { ...areaMetrics(element, areaTextNode), neighborhood: areaNeighborhood(element, source, areaTextNode),
          colorTokens: areaColorTokens(element), tokens, component, editableText: Boolean(directText), hasParent: Boolean(element.parentElement) },
        anchor: { ...bridge?.anchor, ...described.anchor },
        section: bridge?.section ?? described.section,
        point: position }, origin);
    }
    if (inspect) addEventListener('DOMContentLoaded', () => {
      if (activeSelector) {
        picked = source.find(activeSelector)[0];
        point = { x: .5, y: .5 };
      }
      for (const element of document.querySelectorAll(sections)) {
        if (!element.hasAttribute('tabindex')) element.tabIndex = 0;
      }
      for (const { selector } of rules) {
        const elements = document.querySelectorAll(selector);
        if (elements.length === 1) elements[0].setAttribute('data-policy-canvas-pick', '');
      }
    }, { once: true });
    addEventListener('click', pick, true);
    if (inspect) addEventListener('keydown', event => { if (['Enter', ' '].includes(event.key)) pick(event); }, true);
    // Let the preview handle its own button clicks before offering screen editing.
    else addEventListener('click', pickViewButton);
    addEventListener('message', event => {
      if (event.source !== parent || event.origin !== origin) return;
      if (event.data?.type === 'policy-canvas:area-clear') clear();
      if (event.data?.type === 'policy-canvas:area-parent' && picked?.parentElement) {
        const element = picked.parentElement;
        const cssPath = elementPath(element);
        if (cssPath) select(element, cssPath, point);
      }
      if (inspect && event.data?.type === 'policy-canvas:review-import') {
        const { anchor, reviewImportId } = event.data;
        const element = resolveReviewAnchor(anchor);
        const cssPath = element && elementPath(element);
        if (!cssPath) {
          parent.postMessage({ type: 'policy-canvas:review-import-miss', reviewImportId }, origin);
          return;
        }
        element.scrollIntoView({ block: 'center', inline: 'nearest' });
        const box = element.getBoundingClientRect();
        const position = { x: Math.min(1, Math.max(0, (box.left + box.width / 2) / innerWidth)),
          y: Math.min(1, Math.max(0, (box.top + box.height / 2) / innerHeight)) };
        select(element, cssPath, position, reviewImportId);
      }
    });

  })();</script>`;
}

export function htmlAreaEditFrame(rule, patch, interactive = false, highlight = false) {
  // Keep the exact adapter bytes referenced by existing workflow artifacts.
  if (!interactive && !patch?.nearby) return legacyHtmlAreaEditFrame(rule, patch, interactive, highlight);
  const config = JSON.stringify({ selector: rule.selector, component: rule.component, patch, interactive, highlight })
    .replaceAll('<', '\\u003c');
  return `<script>(() => {
    const config = ${config};
    const areaMetrics = ${areaMetrics.toString()};
    const areaNeighborhood = ${areaNeighborhood.toString()};
    const resolveNearbyArea = ${resolveNearbyArea.toString()};
    const areaColorTokens = ${areaColorTokens.toString()};
    const origin = new URL(location.href).origin;
    const notify = (type, fields = {}) => parent.postMessage({ type, ...fields }, origin);
    const areaTextNode = ${areaTextNode.toString()};
    const source = (${areaSource.toString()})();
    addEventListener('DOMContentLoaded', () => requestAnimationFrame(() => {
      const matches = source.find(config.selector);
      if (matches.length !== 1) {
        if (config.interactive) notify('policy-canvas:edit-unavailable');
        return;
      }
      const element = matches[0];
      const sheetElement = document.createElement('style');
      document.head.append(sheetElement);
      const sheet = sheetElement.sheet;
      function createTarget(node, key) {
        const marker = config.component + key;
        // Legacy adapters still match their original marker by exact value.
        const attribute = 'data-policy-canvas-area-changes';
        const markers = new Set(node.getAttribute(attribute)?.split(' ') ?? []);
        markers.add(marker);
        node.setAttribute(attribute, [...markers].join(' '));
        const rule = sheet.insertRule('[' + attribute + '~="' + CSS.escape(marker) +
          '"]:is(*,#pc-area#pc-area#pc-area#pc-area){}', sheet.cssRules.length);
        const style = sheet.cssRules[rule].style;
        const textNode = areaTextNode(node);
        let originalText;
        let appliedText;
        let originalOrder;
        return change => {
          style.cssText = '';
          for (const [property, value] of Object.entries(change?.styles ?? {})) {
            if (CSS.supports(property, value)) style.setProperty(property, value, 'important');
          }
          if (change?.childOrder) {
            originalOrder ??= source.children(node).map(child => source.sourceChildren(node).indexOf(child));
            source.apply(node, change.childOrder);
          } else if (originalOrder) {
            source.apply(node, originalOrder);
            originalOrder = undefined;
          }
          if (!textNode?.isConnected) return;
          if (change?.text !== undefined) {
            if (textNode.data !== appliedText) originalText = textNode.data;
            appliedText = change.text;
            textNode.data = appliedText;
          } else if (appliedText !== undefined) {
            if (textNode.data === appliedText) textNode.data = originalText;
            appliedText = undefined;
          }
        };
      }
      const applySelected = createTarget(element, '');
      const nearby = new Map();
      function apply(patch) {
        applySelected(patch);
        const changes = patch?.nearby ?? {};
        for (const [key, change] of Object.entries(changes)) {
          if (!nearby.has(key)) {
            const node = resolveNearbyArea(element, source, key);
            if (!node) continue;
            nearby.set(key, createTarget(node, '-' + key));
          }
          nearby.get(key)(change);
        }
        for (const [key, applyChange] of nearby) if (!Object.hasOwn(changes, key)) applyChange(undefined);
      }
      if (config.patch) apply(config.patch);
      if (!config.interactive) return;
      if (config.highlight) element.setAttribute('data-policy-canvas-area', '');
      const colorTokens = areaColorTokens(element);
      sheet.insertRule('[data-policy-canvas-move-item], [data-policy-canvas-reorder-item] { touch-action: none !important; }');
      sheet.insertRule(':is([data-policy-canvas-move-item], [data-policy-canvas-reorder-item]) *, ' +
        '[data-policy-canvas-move-item], [data-policy-canvas-reorder-item] { cursor: grab !important; }');
      const bindDrag = ${bindAreaDrag.toString()};
      const order = (${installAreaOrder.toString()})(element, source, bindDrag, childOrder =>
        notify('policy-canvas:edit-order', { component: config.component, childOrder }));
      const geometry = (${installAreaResize.toString()})(element, source, bindDrag, target => !order.itemAt(target), apply,
        (action, values) => notify('policy-canvas:edit-' + action, { component: config.component, ...values }),
        ${areaTranslateParts.toString()});
      addEventListener('message', event => {
        if (event.source === parent && event.origin === origin && event.data?.type === 'policy-canvas:edit-patch') {
          order.cancel();
          geometry.cancel();
          apply(event.data.patch);
          geometry.update(event.data.patch, event.data.resizable === true);
          const reorderable = order.update(event.data.reorderable === true);
          notify('policy-canvas:edit-metrics', { component: config.component, metrics: {
            ...areaMetrics(element, areaTextNode), neighborhood: areaNeighborhood(element, source, areaTextNode), colorTokens, reorderable,
          } });
        }
      });
      notify(config.highlight ? 'policy-canvas:edit-selected' : 'policy-canvas:edit-ready', { component: config.component });
    }), { once: true });
  })();</script>`;
}

function legacyHtmlAreaEditFrame(rule, patch, interactive = false, highlight = false) {
  const config = JSON.stringify({ selector: rule.selector, component: rule.component, patch, interactive, highlight })
    .replaceAll('<', '\\u003c');
  return `<script>(() => {
    const config = ${config};
    const areaMetrics = ${areaMetrics.toString()};
    const areaColorTokens = ${areaColorTokens.toString()};
    const origin = new URL(location.href).origin;
    const notify = (type, fields = {}) => parent.postMessage({ type, ...fields }, origin);
    const areaTextNode = ${areaTextNode.toString()};
    const source = (${areaSource.toString()})();
    addEventListener('DOMContentLoaded', () => requestAnimationFrame(() => {
      const matches = source.find(config.selector);
      if (matches.length !== 1) {
        if (config.interactive) notify('policy-canvas:edit-unavailable');
        return;
      }
      const element = matches[0];
      const textNode = areaTextNode(element);
      let originalText;
      let appliedText;
      const sheetElement = document.createElement('style');
      document.head.append(sheetElement);
      const sheet = sheetElement.sheet;
      // Give the selected-element rule priority over the screen's stylesheet.
      element.setAttribute('data-policy-canvas-edit-target', config.component);
      sheet.insertRule('[data-policy-canvas-edit-target="' + CSS.escape(config.component) + '"]:is(*,#pc-area#pc-area#pc-area#pc-area){}');
      const style = sheet.cssRules[0].style;
      function apply(patch) {
        style.cssText = '';
        for (const [property, value] of Object.entries(patch?.styles ?? {})) {
          if (CSS.supports(property, value)) style.setProperty(property, value, 'important');
        }
        source.apply(element, patch?.childOrder);
        if (!textNode?.isConnected) return;
        if (patch?.text !== undefined) {
          if (textNode.data !== appliedText) originalText = textNode.data;
          appliedText = patch.text;
          textNode.data = appliedText;
        } else if (appliedText !== undefined) {
          if (textNode.data === appliedText) textNode.data = originalText;
          appliedText = undefined;
        }
      }
      if (config.patch) apply(config.patch);
      if (!config.interactive) return;
      if (config.highlight) element.setAttribute('data-policy-canvas-area', '');
      const colorTokens = areaColorTokens(element);
      sheet.insertRule('[data-policy-canvas-move-item], [data-policy-canvas-reorder-item] { touch-action: none !important; }');
      sheet.insertRule(':is([data-policy-canvas-move-item], [data-policy-canvas-reorder-item]) *, ' +
        '[data-policy-canvas-move-item], [data-policy-canvas-reorder-item] { cursor: grab !important; }');
      const bindDrag = ${bindAreaDrag.toString()};
      const order = (${installAreaOrder.toString()})(element, source, bindDrag, childOrder =>
        notify('policy-canvas:edit-order', { component: config.component, childOrder }));
      const geometry = (${installAreaResize.toString()})(element, source, bindDrag, target => !order.itemAt(target), apply,
        (action, values) => notify('policy-canvas:edit-' + action, { component: config.component, ...values }),
        ${areaTranslateParts.toString()});
      addEventListener('message', event => {
        if (event.source === parent && event.origin === origin && event.data?.type === 'policy-canvas:edit-patch') {
          order.cancel();
          geometry.cancel();
          apply(event.data.patch);
          geometry.update(event.data.patch, event.data.resizable === true);
          const reorderable = order.update(event.data.reorderable === true);
          notify('policy-canvas:edit-metrics', { component: config.component, metrics: { ...areaMetrics(element, areaTextNode), colorTokens, reorderable } });
        }
      });
      notify(config.highlight ? 'policy-canvas:edit-selected' : 'policy-canvas:edit-ready', { component: config.component });
    }), { once: true });
  })();</script>`;
}

export function composerEditFrame(rule, viewSpacing, comparison = false, preselected = false, { passive = false } = {}) {
  const config = JSON.stringify(rule).replaceAll('<', '\\u003c');
  return `<style>
    [data-policy-canvas-select], [data-policy-canvas-area] { outline: 2px solid var(--pc-region-accent, #7188a5); outline-offset: 3px; }
    [data-policy-canvas-select] { cursor: pointer; }
    [data-policy-canvas-compare] { outline: 1px solid var(--pc-region-accent); outline-offset: 2px; }
  </style><script>(() => {
    const config = ${config};
    const viewSpacing = ${JSON.stringify(viewSpacing ?? null)};
    const comparison = ${comparison};
    const baselineSize = config.baselinePx ?? (config.baseline === 0 ? 0 : config.spacing[config.baseline]);
    let composer;
    let selecting = false;
    let originalValue = '';
    const origin = new URL(location.href).origin;
    const notify = (type, fields = {}) => parent.postMessage({ type, ...fields }, origin);
    function choose() {
      selecting = false;
      composer.removeAttribute('data-policy-canvas-select');
      if (originalTabIndex === null) composer.removeAttribute('tabindex');
      else composer.setAttribute('tabindex', originalTabIndex);
      notify('policy-canvas:edit-selected', { component: config.component });
    }
    let originalTabIndex;
    addEventListener('DOMContentLoaded', () => requestAnimationFrame(() => {
      if (config.selector) {
        const elements = document.querySelectorAll(config.selector);
        composer = elements.length === 1 ? elements[0] : null;
      } else {
        composer = document.getElementById(config.domId);
        if (composer?.getAttribute('data-a2ui-component') !== config.component) composer = null;
      }
      const style = composer && getComputedStyle(composer);
      if (!style || !composer.getClientRects().length ||
          style.getPropertyValue(config.property) !== baselineSize + 'px' ||
          (!config.automatic && !Object.entries(config.spacing).every(([token, size]) => style.getPropertyValue(token).trim() === size + 'px'))) {
        if (!${passive}) notify('policy-canvas:edit-unavailable');
        return;
      }
      const spacingValue = token => config.automatic && style.getPropertyValue(token).trim() !== config.spacing[token] + 'px'
        ? config.spacing[token] + 'px' : 'var(' + token + ')';
      if (${passive}) {
        if (viewSpacing) composer.style.setProperty(config.property, spacingValue(viewSpacing));
        return;
      }
      originalValue = composer.style.getPropertyValue(config.property);
      const originalPriority = composer.style.getPropertyPriority(config.property);
      originalTabIndex = composer.getAttribute('tabindex');
      addEventListener('message', event => {
        if (selecting || event.source !== parent || event.origin !== origin ||
            event.data?.type !== 'policy-canvas:edit-spacing') return;
        const { spacing } = event.data;
        if (spacing === null) {
          if (originalValue) composer.style.setProperty(config.property, originalValue, originalPriority);
          else composer.style.removeProperty(config.property);
        } else if (typeof spacing === 'string' && Object.hasOwn(config.spacing, spacing)) {
          composer.style.setProperty(config.property, spacingValue(spacing));
        } else return;
        if (comparison && getComputedStyle(composer).getPropertyValue(config.property) === (spacing === null ? baselineSize : config.spacing[spacing]) + 'px') {
          notify('policy-canvas:pm-compared', { version: spacing === null ? 'before' : 'after' });
        }
      });
      if (${preselected}) {
        composer.setAttribute('data-policy-canvas-area', '');
        notify('policy-canvas:edit-selected', { component: config.component });
        return;
      }
      if (viewSpacing || comparison) {
        if (viewSpacing) composer.style.setProperty(config.property, spacingValue(viewSpacing));
        if (comparison) composer.setAttribute('data-policy-canvas-compare', '');
        notify('policy-canvas:edit-ready');
        return;
      }
      selecting = true;
      composer.setAttribute('data-policy-canvas-select', '');
      composer.setAttribute('tabindex', '0');
      document.addEventListener('click', event => {
        if (!selecting || !composer.contains(event.target)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        choose();
      }, true);
      composer.addEventListener('keydown', event => {
        if (!selecting || event.target !== composer || !['Enter', ' '].includes(event.key)) return;
        event.preventDefault();
        choose();
      });
      notify('policy-canvas:edit-ready');
    }), { once: true });
  })();</script>`;
}

export function pmReviewFrame(withoutReply) {
  return `<style>#policy-demo-next,#policy-demo-complete,#policy-demo-guide-open { display: none !important; }</style>
    <script>(() => {
      const withoutReply = ${withoutReply};
      const origin = new URL(location.href).origin;
      const report = step => parent.postMessage({ type: 'policy-canvas:pm-step', step }, origin);
      const session = () => localStorage.getItem('unad-chat-experiment.session');
      let sentRow;
      let sentSession;
      let missingTimer;
      addEventListener('DOMContentLoaded', () => {
        const followups = document.querySelector('#followups');
        const complete = document.querySelector('#policy-demo-complete');
        if (!followups || !complete) return report('unavailable');
        const observer = new MutationObserver(() => {
          if (!sentRow) {
            sentRow = followups.querySelector('article[data-role="user"]');
            if (!sentRow) return;
            sentSession = session();
            report('sent');
            if (!withoutReply) setTimeout(() => {
              if (sentSession === session() && sentRow.isConnected) complete.click();
            }, 1250);
            missingTimer = setTimeout(() => {
              observer.disconnect();
              report('missing');
            }, 4200);
            return;
          }
          const rows = [...document.querySelectorAll('#history-messages article[data-role], #followups article[data-role]')];
          const message = rows.at(-2);
          const answer = rows.at(-1);
          if (!sentSession || session() !== sentSession || message?.dataset.role !== 'user' ||
              message.querySelector('.live-message-body')?.textContent !== sentRow.querySelector('.live-message-body')?.textContent ||
              answer?.dataset.role !== 'assistant' || answer.classList.contains('is-waiting') ||
              !answer.querySelector('.live-message-body')?.textContent.trim() || !complete.disabled) return;
          observer.disconnect();
          clearTimeout(missingTimer);
          report('answered');
        });
        observer.observe(followups, { childList: true, subtree: true, attributes: true, characterData: true });
        const history = document.querySelector('#history-messages');
        if (history) observer.observe(history, { childList: true, subtree: true, attributes: true, characterData: true });
        report('ready');
      }, { once: true });
    })();</script>`;
}
