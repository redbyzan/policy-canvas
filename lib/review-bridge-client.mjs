import { buildElementAnchor, inferSectionFromElement, normalizeWhitespace } from '@html-review-bridge/core';

const origin = new URL(location.href).origin;
const inspecting = new URLSearchParams(location.search).get('pm') === 'inspect';
const anchorOnly = document.currentScript?.hasAttribute('data-policy-canvas-anchor-only');
if (anchorOnly) {
  globalThis.policyCanvasReviewBridge = {
    inspect: element => ({ anchor: buildElementAnchor(element), section: inferSectionFromElement(element) }),
  };
}
const sections = '[data-section], [data-slide], [data-a2ui-component], form, nav, header, aside, [role="region"], [role="tabpanel"], section, article';
const registeredAreas = JSON.parse(document.getElementById('policy-canvas-design-areas')?.textContent ?? '[]').join(', ');
let selected;

function clearSelection() {
  selected?.removeAttribute('data-policy-canvas-area');
  selected = undefined;
}

if (inspecting && !anchorOnly) {
  document.addEventListener('mousedown', event => {
    if (event.button === 0) event.preventDefault();
  }, true);
}

document.addEventListener('click', event => {
  if (anchorOnly || !(event.target instanceof Element)) return;
  const editable = registeredAreas && event.target.closest(registeredAreas);
  const element = editable || event.target.closest(sections) || event.target;
  if (element.matches('html, body') || !element.getClientRects().length) return;
  if (inspecting) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  const anchor = buildElementAnchor(element);
  const section = inferSectionFromElement(element);
  const label = element.getAttribute('aria-label') || element.querySelector('h1, h2, h3')?.textContent ||
    (element.id === 'composer' ? '메시지 입력창' : section.title ?? (element.id || anchor.tagName));
  clearSelection();
  selected = element;
  selected.setAttribute('data-policy-canvas-area', '');
  const box = element.getBoundingClientRect();
  const x = event.detail ? event.clientX : box.left + box.width / 2;
  const y = event.detail ? event.clientY : box.top + box.height / 2;
  const point = { x: x / innerWidth, y: y / innerHeight };
  parent.postMessage({ type: 'policy-canvas:area', anchor, section, point, label: normalizeWhitespace(label).slice(0, 120) }, origin);
}, true);

addEventListener('message', event => {
  if (!anchorOnly && event.source === parent && event.origin === origin && event.data?.type === 'policy-canvas:area-clear') clearSelection();
});
