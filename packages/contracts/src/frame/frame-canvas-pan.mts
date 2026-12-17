import type { ScreenFrameMessage } from '../frame-messages.mjs';

interface TouchPanDrag {
  id: number;
  x: number;
  y: number;
  target: Element;
  started?: boolean;
}

export function installFrameCanvasPan(origin: string): void {
  let drag: TouchPanDrag | undefined;
  const keepsTouch = 'input, textarea, select, [contenteditable]:not([contenteditable=false]), ' +
    '[data-policy-canvas-editor-handle], [data-policy-canvas-move-item], [data-policy-canvas-reorder-item]';

  function scrolls(target: Element, horizontal: boolean): boolean {
    for (let element: Element | null = target; element; element = element.parentElement) {
      const style = getComputedStyle(element);
      const overflow = horizontal ? style.overflowX : style.overflowY;
      const hasRoom = horizontal ? element.scrollWidth > element.clientWidth : element.scrollHeight > element.clientHeight;
      if (hasRoom && (/^(auto|scroll)$/.test(overflow) ||
          (element === document.scrollingElement && overflow === 'visible'))) return true;
    }
    return false;
  }

  addEventListener('touchstart', event => {
    const touch = event.touches[0];
    const target = event.target;
    drag = event.touches.length === 1 && target instanceof Element && !target.closest(keepsTouch)
      ? { id: touch.identifier, x: touch.screenX, y: touch.screenY, target } : undefined;
  }, { passive: true, capture: true });
  addEventListener('touchmove', event => {
    const touch = event.touches[0];
    if (!drag || event.touches.length !== 1 || touch.identifier !== drag.id) return;
    const dx = touch.screenX - drag.x;
    const dy = touch.screenY - drag.y;
    if (!drag.started) {
      if (Math.hypot(dx, dy) < 6) return;
      if (!event.cancelable || scrolls(drag.target, Math.abs(dx) > Math.abs(dy))) {
        drag = undefined;
        return;
      }
      drag.started = true;
    }
    event.preventDefault();
    drag.x = touch.screenX;
    drag.y = touch.screenY;
    parent.postMessage({ type: 'policy-canvas:touch-pan', dx, dy } satisfies ScreenFrameMessage, origin);
  }, { passive: false, capture: true });
  for (const type of ['touchend', 'touchcancel']) {
    addEventListener(type, () => { drag = undefined; }, { passive: true, capture: true });
  }
}
