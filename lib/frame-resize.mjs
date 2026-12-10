export function installAreaResize(element, apply, finish) {
  const handle = document.createElement('span');
  handle.setAttribute('data-policy-canvas-editor-handle', '');
  handle.setAttribute('aria-hidden', 'true');
  handle.style.cssText = 'position:fixed;z-index:2147483647;width:14px;height:14px;box-sizing:border-box;' +
    'background:#fff;border:2px solid #4e759f;border-radius:3px;cursor:nwse-resize;touch-action:none;' +
    'transform:translate(-50%,-50%);display:none';
  document.body.append(handle);

  let enabled = false;
  let patch;
  let drag;
  function position() {
    const box = element.getBoundingClientRect();
    const visible = enabled && box.width > 0 && box.height > 0 &&
      box.right >= 0 && box.bottom >= 0 && box.left < innerWidth && box.top < innerHeight;
    handle.style.display = visible ? 'block' : 'none';
    if (visible) {
      handle.style.left = Math.min(innerWidth - 8, Math.max(8, box.right)) + 'px';
      handle.style.top = Math.min(innerHeight - 8, Math.max(8, box.bottom)) + 'px';
    }
  }
  const dimensions = new ResizeObserver(position);
  dimensions.observe(element);
  addEventListener('scroll', position, { capture: true, passive: true });
  addEventListener('resize', position);

  handle.addEventListener('pointerdown', event => {
    if (!enabled || event.button !== 0 || drag) return;
    event.preventDefault();
    const computed = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    const width = parseFloat(computed.width) || box.width;
    const height = parseFloat(computed.height) || box.height;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, width, height, inline: computed.display === 'inline',
      scaleX: element.offsetWidth ? box.width / element.offsetWidth : 1,
      scaleY: element.offsetHeight ? box.height / element.offsetHeight : 1 };
    handle.setPointerCapture(event.pointerId);
  });
  handle.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const dx = (event.clientX - drag.x) / (drag.scaleX || 1);
    const dy = (event.clientY - drag.y) / (drag.scaleY || 1);
    if (!drag.size && Math.hypot(dx, dy) < 2) return;
    const clamp = value => Math.round(Math.min(4096, Math.max(1, value)));
    let width = drag.width + dx;
    let height = drag.height + dy;
    if (event.shiftKey) {
      const scale = Math.abs(dx / drag.width) >= Math.abs(dy / drag.height) ? width / drag.width : height / drag.height;
      width = drag.width * scale;
      height = drag.height * scale;
    }
    drag.size = { width: clamp(width), height: clamp(height) };
    apply({ ...patch, styles: { ...patch?.styles, ...(drag.inline && { display: 'inline-block' }),
      width: drag.size.width + 'px', height: drag.size.height + 'px' } });
    position();
  });
  handle.addEventListener('pointerup', event => {
    if (drag?.id !== event.pointerId) return;
    const { size } = drag;
    drag = undefined;
    if (size) finish(size);
  });
  handle.addEventListener('lostpointercapture', () => {
    if (!drag) return;
    drag = undefined;
    apply(patch);
    position();
  });
  return (value, resizable) => {
    drag = undefined;
    patch = value;
    enabled = resizable;
    position();
  };
}
