// Anchor metadata and conservative matching for HTML Review Bridge review.json v1.
// Each function is serialized with Function#toString, so it must not reference module scope
// other than the sibling functions in `reviewBridgeSelectionSource`.
export interface ReviewAnchorInput {
  tagName?: string;
  cssPath?: unknown;
  strictPath?: boolean;
  stableId?: string | null;
  stableAttributes?: Record<string, string>;
  textQuote?: string;
}

function quote(text: string | null | undefined): string | undefined {
  return text?.replace(/\s+/g, ' ').trim().slice(0, 160);
}

function describeReviewElement(element: HTMLElement, cssPath: string, label: string | undefined) {
  const tagName = element.localName;
  const owner = element.closest('[data-slide], [data-section], section, article, form, nav, aside, header, footer, [role="region"]');
  const slide = owner?.getAttribute('data-slide');
  const sectionLabel = owner?.getAttribute('data-section') || owner?.getAttribute('aria-label') ||
    owner?.querySelector('h1, h2, h3')?.textContent || label;
  const stableId = element.id && document.querySelectorAll('#' + CSS.escape(element.id)).length === 1 ? element.id : null;
  const stableAttributes = Object.fromEntries(['data-testid', 'data-id', 'data-anchor', 'name', 'aria-label', 'role']
    .flatMap((name): [string, string][] => {
      const value = element.getAttribute(name);
      return value && value.length <= 120 ? [[name, value]] : [];
    }));
  return {
    anchor: { cssPath, tagName, stableId, stableAttributes, textQuote: { exact: quote(element.innerText ?? element.textContent) } },
    section: { kind: slide ? 'slide' : owner ? 'section' : 'document', identifier: slide || owner?.id || owner?.localName,
      title: quote(sectionLabel) },
  };
}

function resolveReviewAnchor(anchor: ReviewAnchorInput | null | undefined): Element | undefined {
  if (!anchor?.tagName || typeof anchor.cssPath !== 'string') return;
  const candidates = new Set<Element>();
  const add = (selector: string): void => {
    try {
      const nodes = document.querySelectorAll(selector);
      if (nodes.length === 1) candidates.add(nodes[0]);
    } catch { /* The Bridge selector can be unavailable in this frame. */ }
  };
  add(anchor.cssPath);
  const attributes = Object.entries(anchor.stableAttributes ?? {});
  if (!anchor.strictPath) {
    if (anchor.stableId) add('#' + CSS.escape(anchor.stableId));
    for (const [name, value] of attributes) {
      add(CSS.escape(anchor.tagName) + '[' + CSS.escape(name) + '="' + CSS.escape(value) + '"]');
    }
  }
  const exact = [...candidates].filter(element => {
    if (element.localName.toLowerCase() !== anchor.tagName || !element.getClientRects().length ||
        getComputedStyle(element).visibility !== 'visible') return false;
    if (anchor.stableId && element.id !== anchor.stableId) return false;
    if (attributes.some(([name, value]) => element.getAttribute(name) !== value)) return false;
    if (!anchor.textQuote) return true;
    const quotes = [element.textContent, (element as HTMLElement).innerText].filter(Boolean).map(text => quote(text));
    return quotes.includes(anchor.textQuote);
  });
  return exact.length === 1 ? exact[0] : undefined;
}

export const reviewBridgeSelectionSource: string = [quote, describeReviewElement, resolveReviewAnchor]
  .map(fn => fn.toString()).join('\n');
