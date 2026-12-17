import type { DesignEditRule, HtmlAreaPatch } from '../composer-edit.mjs';

// Serialized compatibility data for digest-bound HTML produced through 0.18.1.
// The renderer uses these bytes only to recover an already stored matching digest.
export const historicalIsolatedStorage = `<script>(() => {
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

const areaSourceSource = `function areaSource() {
  if (globalThis.policyCanvasAreaSource) return globalThis.policyCanvasAreaSource;
  const original = new WeakMap();
  const children = parent => Array.from(parent.children).filter(node => !node.hasAttribute('data-policy-canvas-editor-handle'));
  const sourceChildren = parent => original.get(parent) ?? children(parent);
  const remember = parent => {
    if (!original.has(parent)) original.set(parent, children(parent));
    return original.get(parent);
  };

  function find(selector) {
    if (selector === 'html') return [document.documentElement];
    const [root, ...parts] = selector.split(' > ');
    const position = /^([\\w-]+):nth-of-type\\(([1-9]\\d*)\\)$/;
    function at(parent, tag, index) {
      return sourceChildren(parent).filter(node => node.localName === tag)[Number(index) - 1];
    }
    const first = position.exec(root);
    let matches;
    if (root.startsWith('#') && /^#[\\w-]+$/.test(root)) matches = [...document.querySelectorAll(root)];
    else if (first) {
      matches = [...document.getElementsByTagName(first[1])].filter(node =>
        node.parentElement && at(node.parentElement, first[1], first[2]) === node);
    } else return [];
    for (const part of parts) {
      const match = position.exec(part);
      if (!match) return [];
      matches = matches.map(node => at(node, match[1], match[2])).filter(node => node?.isConnected);
    }
    return matches;
  }

  function apply(parent, order) {
    if (!order && !original.has(parent)) return false;
    const source = remember(parent);
    const current = children(parent);
    if (current.length !== source.length || source.some(node => node.parentElement !== parent)) return false;
    const next = order ? Array.from(order, index => source[index]) : source;
    if (next.length !== current.length || next.some(node => !node) || new Set(next).size !== next.length) return false;
    let cursor = current[0];
    for (const node of next) {
      if (node !== cursor) {
        if (typeof parent.moveBefore === 'function') parent.moveBefore(node, cursor ?? null);
        else parent.insertBefore(node, cursor ?? null);
      }
      cursor = node.nextElementSibling;
      while (cursor?.hasAttribute('data-policy-canvas-editor-handle')) cursor = cursor.nextElementSibling;
    }
    return true;
  }

  let draggedPointer;
  addEventListener('pointerdown', event => {
    if (event.isPrimary) draggedPointer = undefined;
  }, true);
  function consumeDragClick(event) {
    if (!event.detail || draggedPointer === undefined) return false;
    if (typeof event.pointerId === 'number' && event.pointerId !== draggedPointer) return false;
    draggedPointer = undefined;
    return true;
  }

  return globalThis.policyCanvasAreaSource = {
    children, sourceChildren, remember, find, apply, consumeDragClick,
    suppressDragClick: pointerId => { draggedPointer = pointerId; },
  };
}`;

const installAreaOrderSource = `function installAreaOrder(parent, source, bindDrag, finish) {
  const items = new Set();
  const focusable = 'a[href], button, input, select, textarea, summary, [contenteditable], [tabindex]';
  let previewing;
  const line = document.createElement('span');
  line.setAttribute('data-policy-canvas-editor-handle', 'insertion');
  line.setAttribute('aria-hidden', 'true');
  line.style.cssText = 'display:none;position:fixed;z-index:2147483647;pointer-events:none;' +
    'border-radius:2px;background:#338cf5;box-shadow:0 0 0 1px #fff';
  document.body.append(line);

  function layout() {
    const style = getComputedStyle(parent);
    const flex = /^(inline-)?flex$/.test(style.display);
    const grid = /^(inline-)?grid$/.test(style.display);
    if ((!flex && !grid) || [...parent.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim())) return;
    const children = source.children(parent);
    if (children.length > 256) return;
    const items = children.filter(node => {
      const childStyle = getComputedStyle(node);
      return childStyle.visibility === 'visible' && !['absolute', 'fixed'].includes(childStyle.position) && node.getClientRects().length;
    });
    if (items.length < 2) return;
    const itemStyle = items.map(node => getComputedStyle(node));
    if (itemStyle.some(item => item.order !== itemStyle[0].order ||
        (grid && ['gridRowStart', 'gridRowEnd', 'gridColumnStart', 'gridColumnEnd'].some(name => !/^(auto|span )/.test(item[name]))))) return;
    const verticalWriting = /^(vertical|sideways)/.test(style.writingMode);
    const inline = flex ? style.flexDirection.startsWith('row') : !style.gridAutoFlow.startsWith('column');
    const horizontal = inline !== verticalWriting;
    const reverse = (flex && style.flexDirection.endsWith('reverse')) !==
      (inline ? style.direction === 'rtl' : verticalWriting && style.writingMode.endsWith('-rl'));
    return { children, items, horizontal, reverse };
  }

  function position() {
    if (previewing?.target === undefined) return;
    const box = previewing.node.getBoundingClientRect();
    const { horizontal, reverse } = previewing.layout;
    line.style.display = 'block';
    line.style.left = (horizontal ? (reverse ? box.right : box.left) - 1 : box.left) + 'px';
    line.style.top = (horizontal ? box.top : (reverse ? box.bottom : box.top) - 1) + 'px';
    line.style.width = (horizontal ? 3 : box.width) + 'px';
    line.style.height = (horizontal ? box.height : 3) + 'px';
  }

  function permutation(group, node, target) {
    const children = source.remember(parent);
    const items = group.items.filter(item => item !== node);
    items.splice(target, 0, node);
    const eligible = new Set(items);
    let offset = 0;
    return group.children.map(item => children.indexOf(eligible.has(item) ? items[offset++] : item));
  }

  function itemAt(target) {
    for (let node = target; node instanceof Element && node !== parent; node = node.parentElement) {
      if (items.has(node)) return node;
    }
  }

  function clearPreview() {
    previewing = undefined;
    line.style.display = 'none';
  }

  const cancel = bindDrag(parent, source, {
    prepare(event) {
      const node = itemAt(event.target);
      if (!node) return;
      const group = layout();
      const index = group?.items.indexOf(node);
      if (!(index >= 0)) return;
      const children = source.remember(parent);
      return { node, layout: group, index, before: group.children.map(child => children.indexOf(child)),
        slots: group.items.map(item => item.getBoundingClientRect()) };
    },
    preview(drag, event) {
      const { slots, index, layout: group, node } = drag;
      let target = index;
      let nearest = Infinity;
      for (let i = 0; i < slots.length; i++) {
        const rect = slots[i];
        const x = event.clientX - (rect.left + rect.width / 2);
        const y = event.clientY - (rect.top + rect.height / 2);
        const distance = group.horizontal ? x * x + 4 * y * y : 4 * x * x + y * y;
        if (distance < nearest) {
          nearest = distance;
          target = i;
        }
      }
      if (target === drag.target) return;
      const order = permutation(group, node, target);
      if (!source.apply(parent, order)) return false;
      drag.target = target;
      drag.order = order;
      previewing = drag;
      position();
    },
    finish({ target, order, index }) {
      clearPreview();
      if (order && target !== index) finish(order);
    },
    cancel({ before }) {
      clearPreview();
      source.apply(parent, before);
    },
  });

  parent.addEventListener('keydown', event => {
    if (previewing || !items.has(event.target) || event.target.matches('input, select, textarea, [contenteditable]')) return;
    const group = layout();
    const index = group?.items.indexOf(event.target);
    if (!(index >= 0)) return;
    const keys = group.horizontal ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
    const direction = keys.indexOf(event.key);
    if (direction === -1) return;
    event.preventDefault();
    const target = index + (direction === Number(group.reverse) ? -1 : 1);
    if (target < 0 || target >= group.items.length) return;
    const order = permutation(group, event.target, target);
    if (source.apply(parent, order)) {
      event.target.focus({ preventScroll: true });
      finish(order);
    }
  });

  const observer = new ResizeObserver(position);
  observer.observe(parent);
  addEventListener('resize', position);
  addEventListener('scroll', position, { capture: true, passive: true });

  function update(active) {
    const group = active ? layout() : undefined;
    const eligible = new Set(group?.items);
    for (const node of items) {
      if (eligible.has(node)) continue;
      if (node.hasAttribute('data-policy-canvas-drag-tab')) {
        node.removeAttribute('data-policy-canvas-drag-tab');
        if (node.getAttribute('tabindex') === '0') node.removeAttribute('tabindex');
      }
      node.removeAttribute('data-policy-canvas-reorder-item');
      observer.unobserve(node);
      items.delete(node);
    }
    for (const node of eligible) {
      if (items.has(node)) continue;
      node.setAttribute('data-policy-canvas-reorder-item', '');
      if (!node.matches(focusable)) {
        node.setAttribute('data-policy-canvas-drag-tab', '');
        node.tabIndex = 0;
      }
      observer.observe(node);
      items.add(node);
    }
    return Boolean(group);
  }

  return { update, cancel, itemAt };
}`;

const areaColorTokensSource = `function areaColorTokens(element) {
  if (!areaColorTokens.probes) {
    const prefix = '--pc-trace-' + Math.random().toString(36).slice(2);
    areaColorTokens.probes = { color: prefix + '-color' };
    if (typeof CSS.registerProperty === 'function') {
      for (const property of ['background-color', 'border-top-color']) {
        const name = prefix + '-' + property;
        CSS.registerProperty({ name, syntax: '*', inherits: false, initialValue: 'none' });
        areaColorTokens.probes[property] = name;
      }
    }
  }

  const probes = areaColorTokens.probes;
  const touched = [];
  const seen = new Set();
  function mark(style) {
    for (const [property, probe] of Object.entries(probes)) {
      const names = property === 'border-top-color' ? [property, 'border-color', 'border-top', 'border'] :
        property === 'background-color' ? [property, 'background'] : [property];
      const declared = [...names, 'all'].find(name => style.getPropertyValue(name));
      if (!declared) continue;
      const value = style.getPropertyValue(declared).trim();
      const colorValue = ['border', 'border-top'].includes(declared)
        ? value.match(/(?:^|\\s)(var\\(\\s*--[\\w-]+(?:\\s*,[^()]*)?\\s*\\))$/)?.[1] ?? value : value;
      const source = /^var\\(\\s*(--[\\w-]+)\\s*(?:,|\\))/i.exec(colorValue)?.[1] ??
        (/^(?:inherit|initial|unset|revert|revert-layer)$/i.test(value) ? value :
          property === 'color' && value.toLowerCase() === 'currentcolor' ? 'inherit' : 'none');
      const priority = style.getPropertyPriority(declared);
      style.setProperty(probe, source, priority);
      touched.push([style, probe]);
    }
  }
  function visitSheet(sheet) {
    if (!sheet || seen.has(sheet) || sheet.disabled) return;
    seen.add(sheet);
    let rules;
    try { rules = sheet.cssRules; }
    catch { return; }
    visitRules(rules);
  }
  function visitRules(rules) {
    for (const rule of rules) {
      if (rule.type === CSSRule.STYLE_RULE || rule.constructor.name === 'CSSNestedDeclarations') mark(rule.style);
      if (rule.cssRules) visitRules(rule.cssRules);
      if (rule.type === CSSRule.IMPORT_RULE) visitSheet(rule.styleSheet);
    }
  }
  try {
    for (const sheet of [...document.styleSheets, ...(document.adoptedStyleSheets ?? [])]) visitSheet(sheet);
    for (let node = element; node; node = node.parentElement) if (node.style) mark(node.style);
    const computed = getComputedStyle(element);
    return Object.fromEntries(Object.entries(probes).flatMap(([property, probe]) => {
      const token = computed.getPropertyValue(probe).trim();
      return /^--[\\w-]+$/.test(token) && CSS.supports('color', computed.getPropertyValue(token).trim()) ? [[property, token]] : [];
    }));
  } finally {
    for (const [style, probe] of touched) style.removeProperty(probe);
  }
}`;

const bindAreaDragSource = `function bindAreaDrag(target, source, { prepare, preview, finish, cancel, threshold = 4 }) {
  let drag;

  function end(commit) {
    if (!drag) return;
    const current = drag;
    drag = undefined;
    if (!current.started) return;
    if (target.hasPointerCapture(current.id)) target.releasePointerCapture(current.id);
    if (commit) finish(current);
    else cancel(current);
  }

  target.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || drag) return;
    const state = prepare(event);
    if (state) drag = { ...state, id: event.pointerId, x: event.clientX, y: event.clientY };
  }, true);

  addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.started) {
      if (Math.hypot(dx, dy) < threshold) return;
      drag.started = true;
      source.suppressDragClick(event.pointerId);
      target.setPointerCapture(event.pointerId);
    }
    event.preventDefault();
    if (preview(drag, event, dx, dy) === false) end(false);
  }, true);

  addEventListener('pointerup', event => {
    if (drag?.id === event.pointerId) end(true);
  }, true);
  addEventListener('pointercancel', event => {
    if (drag?.id === event.pointerId) end(false);
  }, true);
  target.addEventListener('lostpointercapture', event => {
    if (event.target === target && drag?.id === event.pointerId) end(false);
  });
  addEventListener('blur', () => end(false));
  addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !drag?.started) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    end(false);
  }, true);
  for (const type of ['dragstart', 'selectstart']) {
    target.addEventListener(type, event => {
      if (drag) event.preventDefault();
    }, true);
  }
  return () => end(false);
}`;

const installAreaResizeSource = `function installAreaResize(element, source, bindDrag, canMove, apply, finish, translateParts) {
  const handle = document.createElement('span');
  handle.setAttribute('data-policy-canvas-editor-handle', 'resize');
  handle.setAttribute('aria-hidden', 'true');
  handle.title = '끌어서 크기 변경';
  handle.style.cssText = 'position:fixed;z-index:2147483647;box-sizing:border-box;' +
    'border:2px solid #4e759f;border-radius:3px;touch-action:none;transform:translate(-50%,-50%);display:none;' +
    'width:14px;height:14px;background:#fff;cursor:nwse-resize;';
  document.body.append(handle);

  let patch;
  let enabled = false;
  function position() {
    const box = element.getBoundingClientRect();
    const visible = enabled && box.width > 0 && box.height > 0 &&
      box.right >= 0 && box.bottom >= 0 && box.left < innerWidth && box.top < innerHeight;
    handle.style.display = visible ? 'block' : 'none';
    if (visible) {
      handle.style.left = Math.min(innerWidth - 10, Math.max(10, box.right)) + 'px';
      handle.style.top = Math.min(innerHeight - 10, Math.max(10, box.bottom)) + 'px';
    }
  }
  const dimensions = new ResizeObserver(position);
  dimensions.observe(element);
  addEventListener('scroll', position, { capture: true, passive: true });
  addEventListener('resize', position);

  function resize(drag, event, dx, dy) {
    dx /= drag.scaleX || 1;
    dy /= drag.scaleY || 1;
    let width = drag.width + dx;
    let height = drag.height + dy;
    if (event.shiftKey) {
      const scale = Math.abs(dx / drag.width) >= Math.abs(dy / drag.height) ? width / drag.width : height / drag.height;
      width = drag.width * scale;
      height = drag.height * scale;
    }
    const clamp = value => Math.round(Math.min(4096, Math.max(1, value)));
    return { width: clamp(width), height: clamp(height) };
  }

  function addPixels(value, delta) {
    if (!delta) return value;
    return /^-?\\d+(?:\\.\\d+)?px$/.test(value)
      ? (Math.round((parseFloat(value) + delta) * 100) / 100) + 'px'
      : 'calc(' + value + ' ' + (delta < 0 ? '- ' : '+ ') + Math.abs(delta) + 'px)';
  }

  function show(drag, styles) {
    apply({ ...patch, styles: { ...patch?.styles, ...(drag.inline && { display: 'inline-block' }), ...styles } });
    position();
  }

  function restore() {
    apply(patch);
    position();
  }

  const cancelMove = bindDrag(element, source, {
    prepare(event) {
      if (!enabled || !canMove(event.target)) return;
      const computed = getComputedStyle(element);
      return { translate: translateParts(computed.translate), inline: computed.display === 'inline' };
    },
    preview(drag, event, dx, dy) {
      const [x, y, z] = drag.translate;
      drag.value = [addPixels(x, Math.round(dx)), addPixels(y, Math.round(dy)), z].filter(Boolean).join(' ');
      show(drag, { translate: drag.value });
    },
    finish: drag => finish('move', { translate: drag.value }),
    cancel: restore,
  });

  const cancelResize = bindDrag(handle, source, {
    threshold: 2,
    prepare() {
      if (!enabled) return;
      const computed = getComputedStyle(element);
      const box = element.getBoundingClientRect();
      return { width: parseFloat(computed.width) || box.width, height: parseFloat(computed.height) || box.height,
        inline: computed.display === 'inline', scaleX: element.offsetWidth ? box.width / element.offsetWidth : 1,
        scaleY: element.offsetHeight ? box.height / element.offsetHeight : 1 };
    },
    preview(drag, event, dx, dy) {
      drag.values = resize(drag, event, dx, dy);
      show(drag, { width: drag.values.width + 'px', height: drag.values.height + 'px' });
    },
    finish: drag => finish('resize', drag.values),
    cancel: restore,
  });

  return {
    cancel() {
      cancelMove();
      cancelResize();
    },
    update(value, resizable) {
      patch = value;
      enabled = resizable;
      element.toggleAttribute('data-policy-canvas-move-item', enabled);
      position();
    },
  };
}`;

const compactArea = `<script>(() => {
    const config = 0000000000001;
    const areaMetrics = function areaMetrics(element, areaTextNode) {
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
};
    const areaColorTokens = ${areaColorTokensSource};
    const origin = new URL(location.href).origin;
    const notify = (type, fields = {}) => parent.postMessage({ type, ...fields }, origin);
    const areaTextNode = function areaTextNode(element) {
  if (element.matches('script, style, noscript, template')) return;
  const nodes = [...element.childNodes].filter(node => node.nodeType === Node.TEXT_NODE);
  const content = nodes.filter(node => node.data.trim());
  if (content.length === 1) return content[0];
  if (!content.length && nodes.length === 1 && !element.childElementCount) return nodes[0];
};
    const source = (${areaSourceSource})();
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
      const bindDrag = ${bindAreaDragSource};
      const order = (${installAreaOrderSource})(element, source, bindDrag, childOrder =>
        notify('policy-canvas:edit-order', { component: config.component, childOrder }));
      const geometry = (${installAreaResizeSource})(element, source, bindDrag, target => !order.itemAt(target), apply,
        (action, values) => notify('policy-canvas:edit-' + action, { component: config.component, ...values }),
        function areaTranslateParts(value) {
  const parts = value && value !== 'none'
    ? value.match(/(?:[^\\s()]|\\((?:[^()]|\\([^()]*\\))*\\))+/g) ?? [] : [];
  return [parts[0] ?? '0px', parts[1] ?? '0px', parts[2]].filter(Boolean);
});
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

const extendedArea = `<script>(() => {
    const config = 0000000000001;
    const areaMetrics = function areaMetrics(element, areaTextNode) {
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
};
    const areaNeighborhood = function areaNeighborhood(element, source, areaTextNode) {
  const areas = {};
  const selectable = node => !node.matches('html, body, head, script, style, template, noscript') &&
    node.getClientRects().length > 0 && getComputedStyle(node).visibility === 'visible';
  const shorten = value => value?.replace(/\\s+/g, ' ').trim().slice(0, 96);
  const selectedBounds = element.getBoundingClientRect();

  function describe(node, up, down) {
    if (!selectable(node)) return;
    const key = up + ':' + down.join('.');
    const text = areaTextNode(node);
    const style = getComputedStyle(node);
    const { x, y, width, height } = node.getBoundingClientRect();
    const original = source.sourceChildren(node);
    const order = original.length <= 256
      ? source.children(node).map(child => original.indexOf(child)) : [];
    areas[key] = {
      label: [node.getAttribute('aria-label'), node.getAttribute('data-section'), node.getAttribute('placeholder'),
        text?.data, node.querySelector(':scope > :is(h1,h2,h3,legend)')?.textContent,
        node.matches('button,a,summary,[role=button]') ? node.textContent : undefined,
        node.id, node.localName].map(shorten).find(Boolean),
      tag: node.localName, editableText: Boolean(text), bounds: [x, y, width, height].map(Math.round),
      display: style.display, direction: style.direction, flexDirection: style.flexDirection,
      position: style.position, cssOrder: style.order, childCount: original.length,
      childOrder: order.length === original.length && order.every(index => index >= 0) ? order : [],
    };
  }

  function nearbyChildren(node, nextOnPath) {
    const original = source.sourceChildren(node);
    const candidates = original.slice(0, 256).map((child, index) => ({ child, index }))
      .filter(({ child }) => child !== nextOnPath && selectable(child));
    const focusIndex = original.indexOf(nextOnPath);
    if (focusIndex >= 0) candidates.sort((a, b) => Math.abs(a.index - focusIndex) - Math.abs(b.index - focusIndex));
    return candidates;
  }

  const groups = [];
  let node = element;
  let previous;
  for (let up = 0; node && up <= 3; up++) {
    if (node.matches('html')) break;
    describe(node, up, []);
    const children = nearbyChildren(node, previous).slice(0, 8);
    for (const { child, index } of children) describe(child, up, [index]);
    groups.push({ up, children });
    if (node.matches('dialog,[role=dialog],body')) break;
    previous = node;
    node = node.parentElement;
  }
  const descendants = [];
  for (const { up, children } of groups) for (const { child, index } of children) {
    const queue = [{ node: child, path: [index], parents: [] }];
    for (let cursor = 0; cursor < Math.min(queue.length, 48); cursor++) {
      const { node, path, parents } = queue[cursor];
      if (path.length > 1) {
        const bounds = node.getBoundingClientRect();
        const dx = Math.max(0, bounds.left - selectedBounds.right, selectedBounds.left - bounds.right);
        const dy = Math.max(0, bounds.top - selectedBounds.bottom, selectedBounds.top - bounds.bottom);
        const control = node.matches('button, a, input, select, textarea, summary, [role=button]');
        descendants.push({ node, path, up, parents, score: Math.hypot(dx, dy) + (control ? 0 : 160) });
      }
      if (path.length >= 4 || up + path.length >= 6) continue;
      for (const item of nearbyChildren(node).slice(0, 8)) {
        queue.push({ node: item.child, path: [...path, item.index], parents: [...parents, node] });
      }
    }
  }
  descendants.sort((a, b) => a.score - b.score);
  for (const { node, path, up, parents } of descendants) {
    const missing = [...parents, node].map((candidate, index) => ({ candidate, path: path.slice(0, index + 1) }))
      .filter(item => !Object.hasOwn(areas, up + ':' + item.path.join('.')));
    if (Object.keys(areas).length + missing.length > 48) continue;
    for (const item of missing) describe(item.candidate, up, item.path);
  }
  return areas;
};
    const resolveNearbyArea = function resolveNearbyArea(element, source, key) {
  const [up, down] = key.split(':');
  let node = element;
  for (let step = 0; step < Number(up); step++) {
    if (!node || node.matches('dialog,[role=dialog],body,html')) return;
    node = node.parentElement;
  }
  for (const index of down ? down.split('.') : []) {
    node = node && source.sourceChildren(node)[Number(index)];
  }
  if (node?.isConnected && !node.matches('html, body, head, script, style, template, noscript')) return node;
};
    const installInlineEdit = function installInlineEdit(element, config, resolve, areaTextNode, canInteract) {
  const trigger = resolve(config.trigger);
  const value = resolve(config.value);
  const text = value && areaTextNode(value);
  if (!(trigger instanceof HTMLButtonElement) || !text || value.contains(trigger) || trigger.contains(value)) return;

  let input;
  let originalText;
  let savedText;
  let display;
  function finish(save, focus = false) {
    if (!input) return;
    const field = input;
    input = undefined;
    const next = field.value.trim();
    if (save && next && text.isConnected) {
      originalText ??= text.data;
      text.data = savedText = next;
    }
    field.remove();
    if (display.value) value.style.setProperty('display', display.value, display.priority);
    else value.style.removeProperty('display');
    if (focus) trigger.focus({ preventScroll: true });
  }

  function open(event) {
    if (!canInteract() || !text.isConnected || trigger.disabled) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (input) return input.focus({ preventScroll: true });
    const { width } = value.getBoundingClientRect();
    const style = getComputedStyle(value);
    display = { value: value.style.getPropertyValue('display'), priority: value.style.getPropertyPriority('display') };
    input = document.createElement('input');
    input.type = 'text';
    input.maxLength = 100;
    input.value = text.data.trim();
    input.setAttribute('aria-label', config.label);
    input.setAttribute('data-policy-canvas-editor-handle', 'inline-edit');
    input.style.inlineSize = 'min(100%, ' + Math.max(120, Math.ceil(width)) + 'px)';
    input.style.font = style.font;
    input.addEventListener('keydown', key => {
      if (key.isComposing || (key.key !== 'Enter' && key.key !== 'Escape')) return;
      key.preventDefault();
      key.stopImmediatePropagation();
      finish(key.key === 'Enter', true);
    });
    input.addEventListener('blur', () => finish(config.saveOnBlur));
    value.before(input);
    value.style.setProperty('display', 'none', 'important');
    input.focus({ preventScroll: true });
    input.select();
  }

  function reset() {
    finish(false);
    if (savedText !== undefined && text.data === savedText) text.data = originalText;
    originalText = savedText = undefined;
  }

  trigger.addEventListener('click', open, true);
  element.setAttribute('data-policy-canvas-draft-interaction', JSON.stringify(config));
  return { reset, dispose() {
    reset();
    trigger.removeEventListener('click', open, true);
    element.removeAttribute('data-policy-canvas-draft-interaction');
  } };
};
    const canTryInteraction = () => !config.interactive;
    const areaColorTokens = ${areaColorTokensSource};
    const origin = new URL(location.href).origin;
    const notify = (type, fields = {}) => parent.postMessage({ type, ...fields }, origin);
    const areaTextNode = function areaTextNode(element) {
  if (element.matches('script, style, noscript, template')) return;
  const nodes = [...element.childNodes].filter(node => node.nodeType === Node.TEXT_NODE);
  const content = nodes.filter(node => node.data.trim());
  if (content.length === 1) return content[0];
  if (!content.length && nodes.length === 1 && !element.childElementCount) return nodes[0];
};
    const source = (${areaSourceSource})();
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
      let interaction;
      let interactionConfig;
      function apply(patch) {
        const nextInteraction = patch?.interaction;
        const changed = JSON.stringify(interactionConfig) !== JSON.stringify(nextInteraction);
        if (changed) interaction?.dispose();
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
        if (changed || (nextInteraction && !interaction)) {
          interactionConfig = nextInteraction;
          interaction = nextInteraction && installInlineEdit(element, nextInteraction,
            key => resolveNearbyArea(element, source, key), areaTextNode, canTryInteraction);
        }
      }
      function resetInteraction() { interaction?.reset(); }
      if (config.patch) apply(config.patch);
      if (!config.interactive) return;
      if (config.highlight) element.setAttribute('data-policy-canvas-area', '');
      const colorTokens = areaColorTokens(element);
      sheet.insertRule('[data-policy-canvas-move-item], [data-policy-canvas-reorder-item] { touch-action: none !important; }');
      sheet.insertRule(':is([data-policy-canvas-move-item], [data-policy-canvas-reorder-item]) *, ' +
        '[data-policy-canvas-move-item], [data-policy-canvas-reorder-item] { cursor: grab !important; }');
      const bindDrag = ${bindAreaDragSource};
      const order = (${installAreaOrderSource})(element, source, bindDrag, childOrder =>
        notify('policy-canvas:edit-order', { component: config.component, childOrder }));
      const geometry = (${installAreaResizeSource})(element, source, bindDrag, target => !order.itemAt(target), apply,
        (action, values) => notify('policy-canvas:edit-' + action, { component: config.component, ...values }),
        function areaTranslateParts(value) {
  const parts = value && value !== 'none'
    ? value.match(/(?:[^\\s()]|\\((?:[^()]|\\([^()]*\\))*\\))+/g) ?? [] : [];
  return [parts[0] ?? '0px', parts[1] ?? '0px', parts[2]].filter(Boolean);
});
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

const publicTranslate = `function areaTranslateParts(value) {
  const parts = value && value !== 'none'
    ? value.match(/(?:[^\\s()]|\\((?:[^()]|\\([^()]*\\))*\\))+/g) ?? [] : [];
  return [parts[0] ?? '0px', parts[1] ?? '0px', parts[2]].filter(Boolean);
}`;
const transitionalTranslate = `function areaTranslateParts(value) {
    const parts = value && value !== 'none'
        ? value.match(/(?:[^\\s()]|\\((?:[^()]|\\([^()]*\\))*\\))+/g) ?? [] : [];
    return [parts[0] ?? '0px', parts[1] ?? '0px', parts[2]].filter((part) => Boolean(part));
}`;

const composer = `<style>
    [data-policy-canvas-select], [data-policy-canvas-area] { outline: 2px solid var(--pc-region-accent, #7188a5); outline-offset: 3px; }
    [data-policy-canvas-select] { cursor: pointer; }
    [data-policy-canvas-compare] { outline: 1px solid var(--pc-region-accent); outline-offset: 2px; }
  </style><script>(() => {
    const config = 0000000000001;
    const viewSpacing = 0000000000002;
    const comparison = false;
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
        if (!false) notify('policy-canvas:edit-unavailable');
        return;
      }
      const spacingValue = token => config.automatic && style.getPropertyValue(token).trim() !== config.spacing[token] + 'px'
        ? config.spacing[token] + 'px' : 'var(' + token + ')';
      if (false) {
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
      if (false) {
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

export function historicalHtmlAreaEditFrame(rule: DesignEditRule, patch: HtmlAreaPatch, transitional = false): string {
  const config = JSON.stringify({ selector: rule.selector, component: rule.component, patch, interactive: false, highlight: false })
    .replaceAll('<', '\\u003c');
  const template = patch.nearby || patch.interaction ? extendedArea : compactArea;
  const script = transitional ? template.replace(publicTranslate, () => transitionalTranslate) : template;
  return script.replace('0000000000001', () => config);
}

export function historicalComposerEditFrame(rule: DesignEditRule, spacing: string, passive = false): string {
  const config = JSON.stringify(rule).replaceAll('<', '\\u003c');
  const template = passive ? composer.replace('if (!false) notify', 'if (!true) notify').replace('if (false) {', 'if (true) {') : composer;
  return template.replace(/000000000000[12]/g, token => token === '0000000000001' ? config : JSON.stringify(spacing));
}
