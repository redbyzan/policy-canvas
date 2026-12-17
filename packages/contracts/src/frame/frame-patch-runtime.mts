import type { HtmlAreaChange, HtmlAreaPatch } from '../composer-edit.mjs';
import type { AreaPatcher, AreaPatcherDeps, AreaPatcherOptions } from './frame-runtime-types.mjs';

// Serialized into the iframe with Function.prototype.toString. It must stay self-contained:
// everything it uses comes from its parameters or from browser globals.
export function createAreaPatcher(options: AreaPatcherOptions, deps: AreaPatcherDeps): AreaPatcher {
  const { element, source, component, canTryInteraction } = options;
  const { areaTextNode, resolveNearbyArea, installInlineEdit } = deps;
  const sheetElement = document.createElement('style');
  document.head.append(sheetElement);
  const sheet = sheetElement.sheet as CSSStyleSheet;

  function createTarget(node: Element, key: string): (change: HtmlAreaChange | null | undefined) => void {
    const marker = component + key;
    // Legacy adapters still match their original marker by exact value.
    const attribute = 'data-policy-canvas-area-changes';
    const markers = new Set(node.getAttribute(attribute)?.split(' ') ?? []);
    markers.add(marker);
    node.setAttribute(attribute, [...markers].join(' '));
    const rule = sheet.insertRule('[' + attribute + '~="' + CSS.escape(marker) +
      '"]:is(*,#pc-area#pc-area#pc-area#pc-area){}', sheet.cssRules.length);
    const style = (sheet.cssRules[rule] as CSSStyleRule).style;
    const textNode = areaTextNode(node);
    let originalText: string | undefined;
    let appliedText: string | undefined;
    let originalOrder: number[] | undefined;
    return change => {
      style.cssText = '';
      for (const [property, value] of Object.entries(change?.styles ?? {})) {
        if (CSS.supports(property, value)) style.setProperty(property, value, 'important');
      }
      if (change?.childOrder) {
        originalOrder ??= source.children(node).map(child => source.sourceChildren(node).indexOf(child));
        source.apply(node, change.childOrder);
      } else if (originalOrder) {
        source.apply(node, originalOrder);
        originalOrder = undefined;
      }
      if (!textNode?.isConnected) return;
      if (change?.text !== undefined) {
        if (textNode.data !== appliedText) originalText = textNode.data;
        appliedText = change.text;
        textNode.data = appliedText;
      } else if (appliedText !== undefined) {
        if (textNode.data === appliedText) textNode.data = originalText ?? '';
        appliedText = undefined;
      }
    };
  }

  const applySelected = createTarget(element, '');
  const nearby = new Map<string, (change: HtmlAreaChange | null | undefined) => void>();
  let interaction: ReturnType<typeof installInlineEdit> | undefined;
  let interactionConfig: HtmlAreaPatch['interaction'];
  function apply(patch: HtmlAreaPatch | null | undefined): void {
    const nextInteraction = patch?.interaction;
    const changed = JSON.stringify(interactionConfig) !== JSON.stringify(nextInteraction);
    if (changed) interaction?.dispose();
    applySelected(patch);
    const changes = patch?.nearby ?? {};
    for (const [key, change] of Object.entries(changes)) {
      let applyNearby = nearby.get(key);
      if (!applyNearby) {
        const node = resolveNearbyArea(element, source, key);
        if (!node) continue;
        applyNearby = createTarget(node, '-' + key);
        nearby.set(key, applyNearby);
      }
      applyNearby(change);
    }
    for (const [key, applyChange] of nearby) if (!Object.hasOwn(changes, key)) applyChange(undefined);
    if (changed || (nextInteraction && !interaction)) {
      interactionConfig = nextInteraction;
      interaction = nextInteraction && installInlineEdit(element, { ...nextInteraction },
        key => resolveNearbyArea(element, source, key), areaTextNode, canTryInteraction);
    }
  }
  function resetInteraction(): void { interaction?.reset(); }
  return { apply, sheet, resetInteraction };
}
