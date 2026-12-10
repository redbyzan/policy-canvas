// Keep position-based edit anchors tied to their source nodes when siblings are moved.
export function areaSource() {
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
    const position = /^([\w-]+):nth-of-type\(([1-9]\d*)\)$/;
    function at(parent, tag, index) {
      return sourceChildren(parent).filter(node => node.localName === tag)[Number(index) - 1];
    }
    const first = position.exec(root);
    let matches;
    if (root.startsWith('#') && /^#[\w-]+$/.test(root)) matches = [...document.querySelectorAll(root)];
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

  return globalThis.policyCanvasAreaSource = { children, sourceChildren, remember, find, apply };
}

export function installAreaOrder(parent, source, finish) {
  const handles = new Map();
  let enabled = false;
  let horizontal = true;
  let drag;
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
    for (const [node, handle] of handles) {
      const box = node.getBoundingClientRect();
      const x = horizontal ? box.left + box.width / 2 : box.left >= 32 ? box.left - 16 : box.right + 16;
      const y = horizontal ? (box.top >= 24 ? box.top - 12 : box.bottom + 12) : box.top + box.height / 2;
      const visible = box.width && box.height && box.right >= 0 && box.bottom >= 0 && box.left < innerWidth && box.top < innerHeight;
      handle.style.display = visible ? 'block' : 'none';
      if (visible) {
        handle.style.left = Math.min(innerWidth - 13, Math.max(13, x)) + 'px';
        handle.style.top = Math.min(innerHeight - 10, Math.max(10, y)) + 'px';
      }
    }
    if (drag?.target === undefined) return;
    const box = drag.node.getBoundingClientRect();
    const { reverse } = drag.layout;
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

  function cancel() {
    if (!drag) return;
    const { before } = drag;
    drag = undefined;
    source.apply(parent, before);
    line.style.display = 'none';
    position();
  }

  function addHandle(node) {
    const handle = document.createElement('button');
    const name = node.getAttribute('aria-label') || node.textContent.trim().replace(/\s+/g, ' ').slice(0, 32) || node.localName;
    handle.type = 'button';
    handle.title = name + ' 순서 변경';
    handle.setAttribute('aria-label', handle.title);
    handle.setAttribute('data-policy-canvas-editor-handle', 'reorder');
    handle.textContent = '⋮⋮';
    handle.style.cssText = 'position:fixed;box-sizing:border-box;z-index:2147483647;transform:translate(-50%,-50%);' +
      'width:26px;height:20px;padding:0;border:1px solid #235a96;border-radius:4px;background:#fff;color:#235a96;' +
      'font:bold 13px system-ui;cursor:grab;touch-action:none;display:none';
    document.body.append(handle);
    handles.set(node, handle);

    handle.addEventListener('pointerdown', event => {
      if (!enabled || event.button !== 0 || drag) return;
      const group = layout();
      const index = group?.items.indexOf(node);
      if (!(index >= 0)) return;
      event.preventDefault();
      handle.focus({ preventScroll: true });
      handle.setPointerCapture(event.pointerId);
      const children = source.remember(parent);
      drag = { id: event.pointerId, node, layout: group, index, x: event.clientX, y: event.clientY,
        before: group.children.map(child => children.indexOf(child)),
        slots: group.items.map(item => item.getBoundingClientRect()) };
    });

    handle.addEventListener('pointermove', event => {
      if (drag?.id !== event.pointerId) return;
      const { slots, index, layout: group } = drag;
      if (drag.target === undefined && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 4) return;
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
      if (!source.apply(parent, order)) return cancel();
      drag.target = target;
      drag.order = order;
      position();
    });

    handle.addEventListener('pointerup', event => {
      if (drag?.id !== event.pointerId) return;
      const { target, order, index } = drag;
      drag = undefined;
      line.style.display = 'none';
      if (target !== undefined && target !== index) finish(order);
    });
    handle.addEventListener('lostpointercapture', cancel);
    handle.addEventListener('keydown', event => {
      if (event.key === 'Escape' && drag) {
        event.preventDefault();
        event.stopImmediatePropagation();
        cancel();
        return;
      }
      if (drag) return;
      const group = layout();
      const index = group?.items.indexOf(node);
      if (!(index >= 0)) return;
      const keys = group.horizontal ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
      const direction = keys.indexOf(event.key);
      if (direction === -1) return;
      event.preventDefault();
      const target = index + (direction === Number(group.reverse) ? -1 : 1);
      if (target < 0 || target >= group.items.length) return;
      const order = permutation(group, node, target);
      if (source.apply(parent, order)) {
        position();
        finish(order);
      }
    });
  }

  const observer = new ResizeObserver(position);
  observer.observe(parent);
  addEventListener('resize', position);
  addEventListener('scroll', position, { capture: true, passive: true });

  return active => {
    enabled = active;
    const group = active ? layout() : undefined;
    horizontal = group?.horizontal ?? true;
    const items = group?.items ?? [];
    for (const [node, handle] of handles) {
      if (items.includes(node)) continue;
      observer.unobserve(node);
      handle.remove();
      handles.delete(node);
    }
    for (const item of items) {
      if (!handles.has(item)) {
        addHandle(item);
        observer.observe(item);
      }
    }
    position();
    return Boolean(group);
  };
}
