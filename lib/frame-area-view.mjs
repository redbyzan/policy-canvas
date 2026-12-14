function isViewButton(button) {
  return (button.type === 'button' || !button.form) &&
    !button.matches(':disabled, [aria-disabled="true"], [popovertarget], [commandfor]') &&
    !button.closest('[hidden], [inert], [aria-hidden="true"]');
}

function viewControls(button) {
  const tabs = button.matches('button[role="tab"][aria-selected]');
  const attribute = tabs ? 'aria-selected' : 'aria-pressed';
  const group = tabs ? button.closest('[role="tablist"]') : button.parentElement;
  if (!group) return;
  const selector = tabs ? 'button[role="tab"][aria-selected]' : 'button[type="button"][aria-pressed]';
  if (!button.matches(selector)) return;
  const controls = (tabs ? [...group.querySelectorAll(selector)].filter(item => item.closest('[role="tablist"]') === group)
    : [...group.children].filter(item => item.matches(selector))).filter(isViewButton);
  if (controls.length < 2 || controls.filter(item => item.getAttribute(attribute) === 'true').length !== 1) return;
  return { group, attribute, controls };
}

function captureAreaView(element, elementPath) {
  const controls = [...document.querySelectorAll('button[role="tab"][aria-selected="true"], button[type="button"][aria-pressed="true"]')]
    .flatMap(button => {
      const navigation = viewControls(button);
      if (!navigation || navigation.group.contains(element)) return [];
      const panel = document.getElementById(button.getAttribute('aria-controls') || '');
      if (panel ? !panel.contains(element) : !navigation.group.parentElement?.contains(element)) return [];
      const selector = elementPath(button);
      const label = (button.innerText || button.textContent).replace(/\s+/g, ' ').trim().slice(0, 120);
      return selector && label ? [{ kind: 'tab', selector, label }] : [];
    });
  const details = [];
  for (let node = element.parentElement; node; node = node.parentElement) if (node.matches('details[open]')) {
    const selector = elementPath(node);
    if (selector) details.unshift({ kind: 'details', selector });
  }
  return [...controls, ...details].slice(0, 8);
}

function restoreAreaView(view, source) {
  for (const item of view) {
    const matches = source.find(item.selector);
    if (matches.length !== 1) continue;
    const [element] = matches;
    if (item.kind === 'details' && element.matches('details')) element.open = true;
    if (item.kind !== 'tab') continue;
    const controls = viewControls(element);
    const label = (element.innerText || element.textContent).replace(/\s+/g, ' ').trim().slice(0, 120);
    if (controls?.controls.includes(element) && label === item.label && element.getAttribute(controls.attribute) === 'false') {
      element.click();
    }
  }
}

function recoverLegacyAreaView(draft, source, findTarget) {
  if (!draft.anchor?.stableId && !draft.anchor?.textQuote) return;
  const root = source.find(draft.selector.split(' > ')[0]);
  if (root.length !== 1 || root[0].matches('html, body')) return;
  const groups = [...root[0].querySelectorAll('button[role="tab"][aria-selected="true"], button[type="button"][aria-pressed="true"]')]
    .flatMap(button => {
      const navigation = viewControls(button);
      return navigation?.controls.length === 2 ? [{ button, ...navigation }] : [];
    });
  if (groups.length !== 1) return;
  const { button, controls, attribute } = groups[0];
  const alternative = controls.find(control => control !== button);
  if (alternative?.getAttribute(attribute) !== 'false') return;
  alternative.click();
  if (findTarget(draft)) return;
  const [currentRoot] = source.find(draft.selector.split(' > ')[0]);
  const tabs = currentRoot?.querySelectorAll(attribute === 'aria-selected' ? 'button[role="tab"][aria-selected]' : 'button[type="button"][aria-pressed]');
  const original = [...(tabs ?? [])].find(tab => tab.textContent.trim() === button.textContent.trim());
  if (original?.getAttribute(attribute) === 'false' && isViewButton(original)) original.click();
}

export const areaViewSource = [isViewButton, viewControls, captureAreaView, restoreAreaView, recoverLegacyAreaView]
  .map(fn => fn.toString()).join('\n');
