export interface AreaDragState {
  started?: boolean;
  [key: string]: any;
}
export type AreaDrag<State extends object = Record<string, any>> = State & {
  id: number;
  x: number;
  y: number;
  started?: boolean;
};
export interface AreaDragSource {
  suppressDragClick(pointerId: number): void;
}
export interface AreaDragHandlers<State extends object = Record<string, any>> {
  prepare(event: PointerEvent): State | undefined | void;
  preview(drag: AreaDrag<State>, event: PointerEvent, dx: number, dy: number): boolean | void;
  finish(drag: AreaDrag<State>): void;
  cancel(drag: AreaDrag<State>): void;
  threshold?: number;
}

// Arm on press so that clicks still reach the HTML picker and native controls.
export function bindAreaDrag<State extends object = Record<string, any>>(
  target: Element,
  source: AreaDragSource,
  { prepare, preview, finish, cancel, threshold = 4 }: AreaDragHandlers<State>,
): () => void {
  let drag: AreaDrag<State> | undefined;

  function end(commit: boolean): void {
    if (!drag) return;
    const current = drag;
    drag = undefined;
    if (!current.started) return;
    if (target.hasPointerCapture(current.id)) target.releasePointerCapture(current.id);
    if (commit) finish(current);
    else cancel(current);
  }

  target.addEventListener('pointerdown', event => {
    const pointer = event as PointerEvent;
    if (!pointer.isPrimary || pointer.button !== 0 || drag) return;
    const state = prepare(pointer);
    if (state) drag = { ...state, id: pointer.pointerId, x: pointer.clientX, y: pointer.clientY } as AreaDrag<State>;
  }, true);

  addEventListener('pointermove', event => {
    if (!drag || drag.id !== event.pointerId) return;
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
    if (event.target === target && drag?.id === (event as PointerEvent).pointerId) end(false);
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
}
