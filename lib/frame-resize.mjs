export function installAreaResize(element, apply, finish, translateParts) {
  const handles = Object.fromEntries(['move', 'resize'].map(kind => {
    const handle = document.createElement('span');
    handle.setAttribute('data-policy-canvas-editor-handle', kind);
    handle.setAttribute('aria-hidden', 'true');
    handle.title = kind === 'move' ? '끌어서 이동' : '끌어서 크기 변경';
    handle.style.cssText = 'position:fixed;z-index:2147483647;box-sizing:border-box;' +
      'border:2px solid #4e759f;border-radius:3px;touch-action:none;transform:translate(-50%,-50%);display:none;';
    handle.style.cssText += kind === 'move'
      ? 'width:20px;height:20px;background:#4e759f;color:#fff;font:14px/16px system-ui;text-align:center;cursor:move;'
      : 'width:14px;height:14px;background:#fff;cursor:nwse-resize;';
    if (kind === 'move') handle.textContent = '✥';
    document.body.append(handle);
    return [kind, handle];
  }));

  let enabled = false;
  let patch;
  let drag;
  function position() {
    const box = element.getBoundingClientRect();
    const visible = enabled && box.width > 0 && box.height > 0 &&
      box.right >= 0 && box.bottom >= 0 && box.left < innerWidth && box.top < innerHeight;
    for (const [kind, handle] of Object.entries(handles)) {
      handle.style.display = visible ? 'block' : 'none';
      if (!visible) continue;
      const x = kind === 'move' ? box.left : box.right;
      const y = kind === 'move' ? box.top : box.bottom;
      handle.style.left = Math.min(innerWidth - 10, Math.max(10, x)) + 'px';
      handle.style.top = Math.min(innerHeight - 10, Math.max(10, y)) + 'px';
    }
  }
  const dimensions = new ResizeObserver(position);
  dimensions.observe(element);
  addEventListener('scroll', position, { capture: true, passive: true });
  addEventListener('resize', position);

  function resize(event, dx, dy) {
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
    return /^-?\d+(?:\.\d+)?px$/.test(value)
      ? (Math.round((parseFloat(value) + delta) * 100) / 100) + 'px'
      : 'calc(' + value + ' ' + (delta < 0 ? '- ' : '+ ') + Math.abs(delta) + 'px)';
  }

  for (const [kind, handle] of Object.entries(handles)) {
    handle.addEventListener('pointerdown', event => {
      if (!enabled || event.button !== 0 || drag) return;
      event.preventDefault();
      const computed = getComputedStyle(element);
      const box = element.getBoundingClientRect();
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, translate: translateParts(computed.translate),
        width: parseFloat(computed.width) || box.width, height: parseFloat(computed.height) || box.height,
        inline: computed.display === 'inline', scaleX: element.offsetWidth ? box.width / element.offsetWidth : 1,
        scaleY: element.offsetHeight ? box.height / element.offsetHeight : 1 };
      handle.setPointerCapture(event.pointerId);
    });
    handle.addEventListener('pointermove', event => {
      if (drag?.id !== event.pointerId) return;
      const dx = Math.round(event.clientX - drag.x);
      const dy = Math.round(event.clientY - drag.y);
      if (!drag.values && Math.hypot(dx, dy) < 2) return;
      let styles;
      if (kind === 'move') {
        const [x, y, z] = drag.translate;
        const translate = [addPixels(x, dx), addPixels(y, dy), z].filter(Boolean).join(' ');
        drag.values = { translate };
        styles = { translate };
      } else {
        drag.values = resize(event, dx, dy);
        styles = { width: drag.values.width + 'px', height: drag.values.height + 'px' };
      }
      apply({ ...patch, styles: { ...patch?.styles, ...(drag.inline && { display: 'inline-block' }), ...styles } });
      position();
    });
    handle.addEventListener('pointerup', event => {
      if (drag?.id !== event.pointerId) return;
      const { values } = drag;
      drag = undefined;
      if (values) finish(kind, values);
    });
    handle.addEventListener('lostpointercapture', () => {
      if (!drag) return;
      drag = undefined;
      apply(patch);
      position();
    });
  }
  return (value, resizable) => {
    drag = undefined;
    patch = value;
    enabled = resizable;
    position();
  };
}
