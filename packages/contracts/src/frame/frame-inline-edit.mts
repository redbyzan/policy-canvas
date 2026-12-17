export interface InlineEditConfig {
  trigger: string;
  value: string;
  label: string;
  saveOnBlur?: boolean;
  [key: string]: unknown;
}
export interface InlineEditHandle {
  reset(): void;
  dispose(): void;
}

// This runs inside the registered prototype's iframe. Values are local to the HTML preview.
export function installInlineEdit(
  element: Element,
  config: InlineEditConfig,
  resolve: (key: string) => Element | null | undefined,
  areaTextNode: (node: Element) => Text | null | undefined,
  canInteract: () => boolean,
): InlineEditHandle | undefined {
  const resolved = resolve(config.trigger);
  const value = resolve(config.value);
  const text = value && areaTextNode(value);
  if (!(resolved instanceof HTMLButtonElement) || !value || !text || value.contains(resolved) || resolved.contains(value)) return;
  const trigger: HTMLButtonElement = resolved;
  const target = value as HTMLElement;

  let input: HTMLInputElement | undefined;
  let originalText: string | undefined;
  let savedText: string | undefined;
  let display: { value: string; priority: string } | undefined;
  function finish(save: boolean | undefined, focus = false): void {
    if (!input) return;
    const field = input;
    input = undefined;
    const next = field.value.trim();
    if (save && next && text!.isConnected) {
      originalText ??= text!.data;
      text!.data = savedText = next;
    }
    field.remove();
    if (display!.value) target.style.setProperty('display', display!.value, display!.priority);
    else target.style.removeProperty('display');
    if (focus) trigger.focus({ preventScroll: true });
  }

  function open(event: Event): void {
    if (!canInteract() || !text!.isConnected || trigger.disabled) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (input) return input.focus({ preventScroll: true });
    const { width } = value!.getBoundingClientRect();
    const style = getComputedStyle(value!);
    display = { value: target.style.getPropertyValue('display'), priority: target.style.getPropertyPriority('display') };
    const field = input = document.createElement('input');
    field.type = 'text';
    field.maxLength = 100;
    field.value = text!.data.trim();
    field.setAttribute('aria-label', config.label);
    field.setAttribute('data-policy-canvas-editor-handle', 'inline-edit');
    field.style.inlineSize = 'min(100%, ' + Math.max(120, Math.ceil(width)) + 'px)';
    field.style.font = style.font;
    field.addEventListener('keydown', key => {
      if (key.isComposing || (key.key !== 'Enter' && key.key !== 'Escape')) return;
      key.preventDefault();
      key.stopImmediatePropagation();
      finish(key.key === 'Enter', true);
    });
    field.addEventListener('blur', () => finish(config.saveOnBlur));
    target.before(field);
    target.style.setProperty('display', 'none', 'important');
    field.focus({ preventScroll: true });
    field.select();
  }

  function reset(): void {
    finish(false);
    if (savedText !== undefined && text!.data === savedText) text!.data = originalText!;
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
