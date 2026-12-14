// This runs inside the registered prototype's iframe. Values are local to the HTML preview.
export function installInlineEdit(element, config, resolve, areaTextNode, canInteract) {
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
}
