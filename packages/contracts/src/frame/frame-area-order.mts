import type { AreaDragHandlers, AreaDragSource } from './frame-drag.mjs';

export interface AreaSource extends AreaDragSource {
  children(parent: Element): Element[];
  sourceChildren(parent: Element): Element[];
  remember(parent: Element): Element[];
  find(selector: string): Element[];
  apply(parent: Element, order?: ArrayLike<number>): boolean;
  consumeDragClick(event: MouseEvent | PointerEvent): boolean;
}
export interface AreaOrderLayout {
  children: Element[];
  items: HTMLElement[];
  horizontal: boolean;
  reverse: boolean;
}
interface OrderDragState {
  node: HTMLElement;
  layout: AreaOrderLayout;
  index: number;
  before: number[];
  slots: DOMRect[];
  target?: number;
  order?: number[];
}
export interface AreaOrderHandle {
  update(active: boolean): boolean;
  cancel(): void;
  itemAt(target: EventTarget | null): HTMLElement | undefined;
}
type MovableParent = Element & { moveBefore?: (node: Node, child: Node | null) => void };
type AreaSourceGlobal = typeof globalThis & { policyCanvasAreaSource?: AreaSource };

// Keep position-based edit anchors tied to their source nodes when siblings are moved.
export function areaSource(): AreaSource {
  const shared = globalThis as AreaSourceGlobal;
  if (shared.policyCanvasAreaSource) return shared.policyCanvasAreaSource;
  const original = new WeakMap<Element, Element[]>();
  const children = (parent: Element): Element[] => Array.from(parent.children).filter(node => !node.hasAttribute('data-policy-canvas-editor-handle'));
  const sourceChildren = (parent: Element): Element[] => original.get(parent) ?? children(parent);
  const remember = (parent: Element): Element[] => {
    if (!original.has(parent)) original.set(parent, children(parent));
    return original.get(parent)!;
  };

  function find(selector: string): Element[] {
    if (selector === 'html') return [document.documentElement];
    const [root, ...parts] = selector.split(' > ');
    const position = /^([\w-]+):nth-of-type\(([1-9]\d*)\)$/;
    function at(parent: Element, tag: string, index: string): Element | undefined {
      return sourceChildren(parent).filter(node => node.localName === tag)[Number(index) - 1];
    }
    const first = position.exec(root);
    let matches: Element[];
    if (root.startsWith('#') && /^#[\w-]+$/.test(root)) matches = [...document.querySelectorAll(root)];
    else if (first) {
      matches = [...document.getElementsByTagName(first[1])].filter(node =>
        node.parentElement && at(node.parentElement, first[1], first[2]) === node);
    } else return [];
    for (const part of parts) {
      const match = position.exec(part);
      if (!match) return [];
      matches = matches.map(node => at(node, match[1], match[2])).filter((node): node is Element => Boolean(node?.isConnected));
    }
    return matches;
  }

  function apply(parent: Element, order?: ArrayLike<number>): boolean {
    if (!order && !original.has(parent)) return false;
    const source = remember(parent);
    const current = children(parent);
    if (current.length !== source.length || source.some(node => node.parentElement !== parent)) return false;
    const next = order ? Array.from(order, index => source[index]) : source;
    if (next.length !== current.length || next.some(node => !node) || new Set(next).size !== next.length) return false;
    let cursor: Element | null = current[0];
    for (const node of next) {
      if (node !== cursor) {
        if (typeof (parent as MovableParent).moveBefore === 'function') (parent as MovableParent).moveBefore!(node, cursor ?? null);
        else parent.insertBefore(node, cursor ?? null);
      }
      cursor = node.nextElementSibling;
      while (cursor?.hasAttribute('data-policy-canvas-editor-handle')) cursor = cursor.nextElementSibling;
    }
    return true;
  }

  let draggedPointer: number | undefined;
  addEventListener('pointerdown', event => {
    if (event.isPrimary) draggedPointer = undefined;
  }, true);
  function consumeDragClick(event: MouseEvent | PointerEvent): boolean {
    if (!event.detail || draggedPointer === undefined) return false;
    if ('pointerId' in event && typeof event.pointerId === 'number' && event.pointerId !== draggedPointer) return false;
    draggedPointer = undefined;
    return true;
  }

  return shared.policyCanvasAreaSource = {
    children, sourceChildren, remember, find, apply, consumeDragClick,
    suppressDragClick: (pointerId: number) => { draggedPointer = pointerId; },
  };
}

export function installAreaOrder(
  parent: Element,
  source: AreaSource,
  bindDrag: <State extends object>(target: Element, source: AreaDragSource, handlers: AreaDragHandlers<State>) => () => void,
  finish: (order: number[]) => void,
): AreaOrderHandle {
  const items = new Set<HTMLElement>();
  const focusable = 'a[href], button, input, select, textarea, summary, [contenteditable], [tabindex]';
  let previewing: (OrderDragState & { target?: number }) | undefined;
  const line = document.createElement('span');
  line.setAttribute('data-policy-canvas-editor-handle', 'insertion');
  line.setAttribute('aria-hidden', 'true');
  line.style.cssText = 'display:none;position:fixed;z-index:2147483647;pointer-events:none;' +
    'border-radius:2px;background:#338cf5;box-shadow:0 0 0 1px #fff';
  document.body.append(line);

  function layout(): AreaOrderLayout | undefined {
    const style = getComputedStyle(parent);
    const flex = /^(inline-)?flex$/.test(style.display);
    const grid = /^(inline-)?grid$/.test(style.display);
    if ((!flex && !grid) || [...parent.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent!.trim())) return;
    const children = source.children(parent);
    if (children.length > 256) return;
    const items = (children as HTMLElement[]).filter(node => {
      const childStyle = getComputedStyle(node);
      return childStyle.visibility === 'visible' && !['absolute', 'fixed'].includes(childStyle.position) && node.getClientRects().length;
    });
    if (items.length < 2) return;
    const itemStyle = items.map(node => getComputedStyle(node));
    if (itemStyle.some(item => item.order !== itemStyle[0].order ||
        (grid && (['gridRowStart', 'gridRowEnd', 'gridColumnStart', 'gridColumnEnd'] as const).some(name => !/^(auto|span )/.test(item[name]))))) return;
    const verticalWriting = /^(vertical|sideways)/.test(style.writingMode);
    const inline = flex ? style.flexDirection.startsWith('row') : !style.gridAutoFlow.startsWith('column');
    const horizontal = inline !== verticalWriting;
    const reverse = (flex && style.flexDirection.endsWith('reverse')) !==
      (inline ? style.direction === 'rtl' : verticalWriting && style.writingMode.endsWith('-rl'));
    return { children, items, horizontal, reverse };
  }

  function position(): void {
    if (previewing?.target === undefined) return;
    const box = previewing.node.getBoundingClientRect();
    const { horizontal, reverse } = previewing.layout;
    line.style.display = 'block';
    line.style.left = (horizontal ? (reverse ? box.right : box.left) - 1 : box.left) + 'px';
    line.style.top = (horizontal ? box.top : (reverse ? box.bottom : box.top) - 1) + 'px';
    line.style.width = (horizontal ? 3 : box.width) + 'px';
    line.style.height = (horizontal ? box.height : 3) + 'px';
  }

  function permutation(group: AreaOrderLayout, node: HTMLElement, target: number): number[] {
    const children = source.remember(parent);
    const items = group.items.filter(item => item !== node);
    items.splice(target, 0, node);
    const eligible = new Set<Element>(items);
    let offset = 0;
    return group.children.map(item => children.indexOf(eligible.has(item) ? items[offset++] : item));
  }

  function itemAt(target: EventTarget | null): HTMLElement | undefined {
    for (let node = target; node instanceof Element && node !== parent; node = node.parentElement) {
      if (items.has(node as HTMLElement)) return node as HTMLElement;
    }
  }

  function clearPreview(): void {
    previewing = undefined;
    line.style.display = 'none';
  }

  const cancel = bindDrag<OrderDragState>(parent, source, {
    prepare(event) {
      const node = itemAt(event.target);
      if (!node) return;
      const group = layout();
      const index = group?.items.indexOf(node);
      if (!group || index === undefined || !(index >= 0)) return;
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
    const keyEvent = event as KeyboardEvent;
    const current = keyEvent.target as HTMLElement;
    if (previewing || !items.has(current) || current.matches('input, select, textarea, [contenteditable]')) return;
    const group = layout();
    const index = group?.items.indexOf(current);
    if (!group || index === undefined || !(index >= 0)) return;
    const keys = group.horizontal ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
    const direction = keys.indexOf(keyEvent.key);
    if (direction === -1) return;
    keyEvent.preventDefault();
    const target = index + (direction === Number(group.reverse) ? -1 : 1);
    if (target < 0 || target >= group.items.length) return;
    const order = permutation(group, current, target);
    if (source.apply(parent, order)) {
      current.focus({ preventScroll: true });
      finish(order);
    }
  });

  const observer = new ResizeObserver(position);
  observer.observe(parent);
  addEventListener('resize', position);
  addEventListener('scroll', position, { capture: true, passive: true });

  function update(active: boolean): boolean {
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
}
