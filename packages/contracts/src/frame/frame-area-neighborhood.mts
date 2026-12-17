import type { AreaSource } from './frame-area-order.mjs';

export interface AreaNeighborhoodEntry {
  label: string | undefined;
  tag: string;
  editableText: boolean;
  bounds: number[];
  display: string;
  direction: string;
  flexDirection: string;
  position: string;
  cssOrder: string;
  childCount: number;
  childOrder: number[];
}
type NeighborhoodSource = Pick<AreaSource, 'children' | 'sourceChildren'>;
interface NearbyChild { child: Element; index: number }

export function areaNeighborhood(
  element: Element,
  source: NeighborhoodSource,
  areaTextNode: (node: Element) => Text | null | undefined,
): Record<string, AreaNeighborhoodEntry> {
  const areas: Record<string, AreaNeighborhoodEntry> = {};
  const selectable = (node: Element): boolean => !node.matches('html, body, head, script, style, template, noscript') &&
    node.getClientRects().length > 0 && getComputedStyle(node).visibility === 'visible';
  const shorten = (value: string | null | undefined): string | undefined => value?.replace(/\s+/g, ' ').trim().slice(0, 96);
  const selectedBounds = element.getBoundingClientRect();

  function describe(node: Element, up: number, down: number[]): void {
    if (!selectable(node)) return;
    const key = up + ':' + down.join('.');
    const text = areaTextNode(node);
    const style = getComputedStyle(node);
    const { x, y, width, height } = node.getBoundingClientRect();
    const original = source.sourceChildren(node);
    const order = original.length <= 256
      ? source.children(node).map(child => original.indexOf(child)) : [];
    areas[key] = {
      label: [node.getAttribute('aria-label'), node.getAttribute('data-section'), node.getAttribute('placeholder'),
        text?.data, node.querySelector(':scope > :is(h1,h2,h3,legend)')?.textContent,
        node.matches('button,a,summary,[role=button]') ? node.textContent : undefined,
        node.id, node.localName].map(shorten).find(Boolean),
      tag: node.localName, editableText: Boolean(text), bounds: [x, y, width, height].map(Math.round),
      display: style.display, direction: style.direction, flexDirection: style.flexDirection,
      position: style.position, cssOrder: style.order, childCount: original.length,
      childOrder: order.length === original.length && order.every(index => index >= 0) ? order : [],
    };
  }

  function nearbyChildren(node: Element, nextOnPath?: Element): NearbyChild[] {
    const original = source.sourceChildren(node);
    const candidates = original.slice(0, 256).map((child, index) => ({ child, index }))
      .filter(({ child }) => child !== nextOnPath && selectable(child));
    const focusIndex = original.indexOf(nextOnPath as Element);
    if (focusIndex >= 0) candidates.sort((a, b) => Math.abs(a.index - focusIndex) - Math.abs(b.index - focusIndex));
    return candidates;
  }

  const groups: { up: number; children: NearbyChild[] }[] = [];
  let node: Element | null = element;
  let previous: Element | undefined;
  for (let up = 0; node && up <= 3; up++) {
    if (node.matches('html')) break;
    describe(node, up, []);
    const children = nearbyChildren(node, previous).slice(0, 8);
    for (const { child, index } of children) describe(child, up, [index]);
    groups.push({ up, children });
    if (node.matches('dialog,[role=dialog],body')) break;
    previous = node;
    node = node.parentElement;
  }
  const descendants: { node: Element; path: number[]; up: number; parents: Element[]; score: number }[] = [];
  for (const { up, children } of groups) for (const { child, index } of children) {
    const queue: { node: Element; path: number[]; parents: Element[] }[] = [{ node: child, path: [index], parents: [] }];
    for (let cursor = 0; cursor < Math.min(queue.length, 48); cursor++) {
      const { node, path, parents } = queue[cursor];
      if (path.length > 1) {
        const bounds = node.getBoundingClientRect();
        const dx = Math.max(0, bounds.left - selectedBounds.right, selectedBounds.left - bounds.right);
        const dy = Math.max(0, bounds.top - selectedBounds.bottom, selectedBounds.top - bounds.bottom);
        const control = node.matches('button, a, input, select, textarea, summary, [role=button]');
        descendants.push({ node, path, up, parents, score: Math.hypot(dx, dy) + (control ? 0 : 160) });
      }
      if (path.length >= 4 || up + path.length >= 6) continue;
      for (const item of nearbyChildren(node).slice(0, 8)) {
        queue.push({ node: item.child, path: [...path, item.index], parents: [...parents, node] });
      }
    }
  }
  descendants.sort((a, b) => a.score - b.score);
  for (const { node, path, up, parents } of descendants) {
    const missing = [...parents, node].map((candidate, index) => ({ candidate, path: path.slice(0, index + 1) }))
      .filter(item => !Object.hasOwn(areas, up + ':' + item.path.join('.')));
    if (Object.keys(areas).length + missing.length > 48) continue;
    for (const item of missing) describe(item.candidate, up, item.path);
  }
  return areas;
}

export function resolveNearbyArea(element: Element, source: Pick<AreaSource, 'sourceChildren'>, key: string): Element | undefined {
  const [up, down] = key.split(':');
  let node: Element | null | undefined = element;
  for (let step = 0; step < Number(up); step++) {
    if (!node || node.matches('dialog,[role=dialog],body,html')) return;
    node = node.parentElement;
  }
  for (const index of down ? down.split('.') : []) {
    node = node && source.sourceChildren(node)[Number(index)];
  }
  if (node?.isConnected && !node.matches('html, body, head, script, style, template, noscript')) return node;
}
