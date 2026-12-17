import type { AreaDrag, AreaDragHandlers, AreaDragSource } from './frame-drag.mjs';

export interface AreaResizePatch {
  styles?: Record<string, string>;
  [key: string]: unknown;
}
export type AreaResizeBindDrag = <State extends object>(
  target: Element,
  source: AreaDragSource,
  handlers: AreaDragHandlers<State>,
) => () => void;

interface MoveState { translate: string[]; inline: boolean; value?: string }
interface ResizeState {
  width: number; height: number; inline: boolean; scaleX: number; scaleY: number;
  values?: { width: number; height: number };
}

export function installAreaResize(
  element: HTMLElement,
  source: AreaDragSource,
  bindDrag: AreaResizeBindDrag,
  canMove: (target: EventTarget | null) => boolean,
  apply: (patch: AreaResizePatch | undefined) => void,
  finish: (kind: 'move' | 'resize', values: Record<string, unknown>) => void,
  translateParts: (translate: string) => string[],
): { cancel(): void; update(value: AreaResizePatch | undefined, resizable: boolean): void } {
  const handle = document.createElement('span');
  handle.setAttribute('data-policy-canvas-editor-handle', 'resize');
  handle.setAttribute('aria-hidden', 'true');
  handle.title = '끌어서 크기 변경';
  handle.style.cssText = 'position:fixed;z-index:2147483647;box-sizing:border-box;' +
    'border:2px solid #4e759f;border-radius:3px;touch-action:none;transform:translate(-50%,-50%);display:none;' +
    'width:14px;height:14px;background:#fff;cursor:nwse-resize;';
  document.body.append(handle);

  let patch: AreaResizePatch | undefined;
  let enabled = false;
  function position(): void {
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

  function resize(drag: AreaDrag<ResizeState>, event: PointerEvent, dx: number, dy: number): { width: number; height: number } {
    dx /= drag.scaleX || 1;
    dy /= drag.scaleY || 1;
    let width = drag.width + dx;
    let height = drag.height + dy;
    if (event.shiftKey) {
      const scale = Math.abs(dx / drag.width) >= Math.abs(dy / drag.height) ? width / drag.width : height / drag.height;
      width = drag.width * scale;
      height = drag.height * scale;
    }
    const clamp = (value: number): number => Math.round(Math.min(4096, Math.max(1, value)));
    return { width: clamp(width), height: clamp(height) };
  }

  function addPixels(value: string, delta: number): string {
    if (!delta) return value;
    return /^-?\d+(?:\.\d+)?px$/.test(value)
      ? (Math.round((parseFloat(value) + delta) * 100) / 100) + 'px'
      : 'calc(' + value + ' ' + (delta < 0 ? '- ' : '+ ') + Math.abs(delta) + 'px)';
  }

  function show(drag: { inline: boolean }, styles: Record<string, string>): void {
    apply({ ...patch, styles: { ...patch?.styles, ...(drag.inline && { display: 'inline-block' }), ...styles } });
    position();
  }

  function restore(): void {
    apply(patch);
    position();
  }

  const cancelMove = bindDrag<MoveState>(element, source, {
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

  const cancelResize = bindDrag<ResizeState>(handle, source, {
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
      const values = drag.values = resize(drag, event, dx, dy);
      show(drag, { width: values.width + 'px', height: values.height + 'px' });
    },
    finish: drag => finish('resize', drag.values!),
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
}
