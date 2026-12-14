// Arm on press so that clicks still reach the HTML picker and native controls.
export function bindAreaDrag(target, source, { prepare, preview, finish, cancel, threshold = 4 }) {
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
}
