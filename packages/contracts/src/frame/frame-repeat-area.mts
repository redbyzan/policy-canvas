import type { RepeatedAreaCandidate, RepeatedAreaScope } from '../composer-edit.mjs';
import type { AreaSourceApi, AreaTextNode, ResolveNearbyArea } from './frame-runtime-types.mjs';

// Sent to the isolated frame as a function. Measurements never include control values or option text.
export function areaRepeatTools(source: AreaSourceApi, areaTextNode: AreaTextNode, resolveNearbyArea: ResolveNearbyArea) {
  const boundary = 'dialog,[role=dialog],body,html';
  const section = 'article,section,li,[role=region],[data-section],[data-a2ui-component],[data-ui-component],[data-component-id],[data-component]';
  const visible = (node: Element) => node.getClientRects().length > 0 && getComputedStyle(node).visibility === 'visible';
  const signature = (node: Element): string => {
    const component = node.getAttribute('data-a2ui-component') ?? node.getAttribute('data-ui-component') ??
      node.getAttribute('data-component-id') ?? node.getAttribute('data-component');
    return JSON.stringify([node.localName, node.getAttribute('role'), node.getAttribute('type'),
      component, node.getAttribute('data-variant'), component ? [] : Array.from(node.classList).sort()]);
  };
  // A compact fingerprint for matching structure, backed by unique element IDs and bounded relative paths.
  const fingerprint = (input: string): string => {
    let value = 2166136261;
    for (let index = 0; index < input.length; index++) {
      value ^= input.charCodeAt(index);
      value = Math.imul(value, 16777619);
    }
    return (value >>> 0).toString(36);
  };
  const itemShape = (node: Element) => fingerprint(JSON.stringify([signature(node), source.children(node).map(signature).sort()]));
  const idOf = (node: Element) => /^[A-Za-z_][A-Za-z0-9_:-]{0,119}$/.test(node.id) &&
    document.querySelectorAll('#' + CSS.escape(node.id)).length === 1 ? node.id : '';
  const labelOf = (node: Element) => {
    const text = node.getAttribute('aria-label') ?? node.querySelector(
      ':scope > header :is(h1,h2,h3,h4), :scope > :is(h1,h2,h3,h4)')?.textContent;
    return text?.replace(/\s+/g, ' ').trim() || '';
  };
  const identity = (node: Element) => fingerprint(JSON.stringify([node.id, node.getAttribute('data-key')]));
  function selectorOf(element: Element): string {
    const parts: string[] = [];
    for (let node: Element | null = element; node && !node.matches('html'); node = node.parentElement) {
      if (/^[A-Za-z_][A-Za-z0-9_-]*$/.test(node.id) && idOf(node)) {
        parts.unshift('#' + node.id);
        break;
      }
      const tag = node.localName;
      const index: number = source.sourceChildren(node.parentElement).filter(sibling => sibling.localName === tag).indexOf(node);
      if (index < 0) return '';
      parts.unshift(tag + ':nth-of-type(' + (index + 1) + ')');
    }
    const selector = parts.join(' > ');
    const matches = source.find(selector);
    return matches.length === 1 && matches[0] === element ? selector : '';
  }
  function targetAt(card: Element, path: number[]) {
    let node = card;
    const parts: string[] = [];
    for (const index of path) {
      const child = source.sourceChildren(node)[index];
      if (!child || child.parentElement !== node) return;
      node = child;
      parts.push(signature(node));
    }
    return { node, shape: fingerprint(JSON.stringify(parts)) };
  }

  function peers(card: Element, shape: string) {
    const parent = card.parentElement;
    return parent ? source.children(parent).filter(node => visible(node) && itemShape(node) === shape) : [];
  }

  function measure(element: Element, keys: string[]): Record<string, RepeatedAreaCandidate> {
    const candidates: Record<string, RepeatedAreaCandidate> = {};
    for (const key of keys) {
      const node = key === '0:' ? element : resolveNearbyArea(element, source, key);
      if (!node || !visible(node)) continue;
      const path: number[] = [];
      for (let card: Element | null = node; card && !card.matches(boundary) && path.length <= 6; card = card.parentElement) {
        if (card.matches(section) || card.localName === 'div' && card.classList.length > 0) {
          const sectionShape = itemShape(card);
          const siblings = peers(card, sectionShape);
          if (siblings.length > 1) {
            const primary = idOf(card);
            const selected = targetAt(card, path);
            const items = siblings.slice(0, 16).map(peer => ({ peer, id: idOf(peer), target: targetAt(peer, path) }));
            const labels = items.map(({ peer }, index) => labelOf(peer).slice(0, 100) || '섹션 ' + (index + 1));
            const sorted = [...items].sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
            const editableText = items.every(({ target }) => Boolean(target && areaTextNode(target.node)));
            const order = (target: Element) => JSON.stringify(source.sourceChildren(target).map(signature));
            const canReorder = items.every(({ target }) => target && order(target.node) === order(node));
            const scope = selected && primary && items.length === siblings.length &&
              items.every(({ id, target }) => id && target?.shape === selected.shape && visible(target.node)) ?
              { sections: sorted.map(({ id }) => id), identities: sorted.map(({ peer }) => identity(peer)), path: [...path], sectionShape, targetShape: selected.shape } : undefined;
            const nodes = items.flatMap(({ target }) => target ? [target.node] : []);
            const selectors = nodes.map(selectorOf).filter(Boolean);
            const owners = [...new Set(nodes.flatMap(node => [
              node.getAttribute('data-policy-canvas-edit-target') ?? '',
              ...(node.getAttribute('data-policy-canvas-active-patches') ?? '').split(' '),
            ]).filter(Boolean))].sort();
            const candidate = { count: Math.min(9999, siblings.length), labels, scope, primary, selectors, owners, editableText,
              childCount: canReorder ? source.sourceChildren(node).length : null };
            if (scope) {
              candidates[key] = candidate;
              break;
            }
            // A repeated anonymous field inside a card is weaker evidence than
            // a corresponding field in another identifiable card.
            if (card.matches(section) && !candidates[key]) candidates[key] = candidate;
          }
        }
        const index: number = source.sourceChildren(card.parentElement).indexOf(card);
        if (index < 0 || index >= 256) break;
        path.unshift(index);
      }
    }
    return candidates;
  }

  function resolveOne(scope: RepeatedAreaScope, id: string, selected: Element) {
    const card = document.getElementById(id);
    if (!card || card.closest(boundary) !== selected.closest(boundary) ||
        idOf(card) !== id || itemShape(card) !== scope.sectionShape ||
        identity(card) !== scope.identities[scope.sections.indexOf(id)]) return;
    const target = targetAt(card, scope.path);
    return target?.shape === scope.targetShape ? target.node : undefined;
  }

  function resolve(scope: RepeatedAreaScope, selected: Element): Map<string, Element> | undefined {
    const first = document.getElementById(scope.sections[0]);
    if (!first || first.closest(boundary) !== selected.closest(boundary)) return;
    const siblings = first.parentElement && source.children(first.parentElement).filter(node =>
      itemShape(node) === scope.sectionShape && (visible(node) || scope.sections.includes(node.id)));
    if (!siblings || siblings.length !== scope.sections.length) return;
    const result = new Map<string, Element>();
    for (const card of siblings) {
      const id = idOf(card);
      const target = targetAt(card, scope.path);
      const index = scope.sections.indexOf(id);
      if (index < 0 || identity(card) !== scope.identities[index] || !target || target.shape !== scope.targetShape) return;
      result.set(id, target.node);
    }
    return result.size === scope.sections.length ? result : undefined;
  }
  return { measure, resolve, resolveOne };
}
