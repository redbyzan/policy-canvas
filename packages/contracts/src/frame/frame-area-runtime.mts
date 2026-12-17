import type { AreaMetrics, AreaTextNode } from './frame-runtime-types.mjs';

// Both functions are serialized into the iframe and must not use module-level bindings.
export function areaTextNode(element: Element): Text | undefined {
  if (element.matches('script, style, noscript, template')) return;
  const nodes = [...element.childNodes].filter((node): node is Text => node.nodeType === Node.TEXT_NODE);
  const content = nodes.filter(node => node.data.trim());
  if (content.length === 1) return content[0];
  if (!content.length && nodes.length === 1 && !element.childElementCount) return nodes[0];
}

export function areaMetrics(element: Element, textNodeOf: AreaTextNode): AreaMetrics {
  const style = getComputedStyle(element);
  const properties = ['display', 'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height', 'box-sizing',
    'margin', 'padding', 'gap', 'position', 'align-items', 'justify-content', 'font-family', 'font-size', 'font-weight',
    'line-height', 'color', 'background-color', 'border', 'border-radius', 'box-shadow', 'text-align', 'fill', 'stroke',
    'flex-direction', 'flex-wrap', 'top', 'left', 'translate', 'align-self', 'padding-inline', 'padding-block',
    'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'border-top-width', 'border-top-style', 'border-top-color'];
  const box = element.getBoundingClientRect();
  return {
    computed: Object.fromEntries(properties.map(name => [name, style.getPropertyValue(name)])),
    directText: textNodeOf(element)?.data.slice(0, 1000),
    childCount: element.childElementCount,
    parentDisplay: element.parentElement ? getComputedStyle(element.parentElement).display : '',
    size: { width: box.width, height: box.height },
  };
}
