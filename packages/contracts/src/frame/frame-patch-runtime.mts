import type { HtmlAreaChange, HtmlAreaPatch } from '../composer-edit.mjs';
import type { AreaPatcher, AreaPatcherDeps, AreaPatcherOptions } from './frame-runtime-types.mjs';

// Serialized into the iframe with Function.prototype.toString. It must stay self-contained:
// everything it uses comes from its parameters or from browser globals.
export function createAreaPatcher(options: AreaPatcherOptions, deps: AreaPatcherDeps): AreaPatcher {
  const { element, source, component, canTryInteraction } = options;
  const { areaTextNode, resolveNearbyArea, installInlineEdit } = deps;
  const repeat = deps.areaRepeatTools(source, areaTextNode, resolveNearbyArea);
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
      const activeAttribute = 'data-policy-canvas-active-patches';
      const active = new Set((node.getAttribute(activeAttribute) ?? '').split(' ').filter(Boolean));
      if (change && (Object.keys(change.styles).length || change.childOrder || change.text !== undefined)) active.add(component);
      else active.delete(component);
      if (active.size) node.setAttribute(activeAttribute, [...active].join(' '));
      else node.removeAttribute(activeAttribute);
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
        if (textNode.data !== appliedText) textNode.data = appliedText;
      } else if (appliedText !== undefined) {
        if (textNode.data === appliedText) textNode.data = originalText ?? '';
        appliedText = undefined;
      }
    };
  }

  const targets = new Map<Element, (change: HtmlAreaChange | undefined) => void>();
  let targetNumber = 0;
  let interaction: ReturnType<typeof installInlineEdit> | undefined;
  let interactionConfig: HtmlAreaPatch['interaction'];
  function apply(patch: HtmlAreaPatch | null | undefined): void {
    const nextInteraction = patch?.interaction;
    const changed = JSON.stringify(interactionConfig) !== JSON.stringify(nextInteraction);
    if (changed) interaction?.dispose();
    const edits = new Map<Element, HtmlAreaChange>();
    const add = (node: Element, change: HtmlAreaChange) => {
      const previous = edits.get(node);
      const overridden = Object.entries(previous?.styles ?? {}).filter(([name]) => !Object.hasOwn(change.styles, name));
      edits.set(node, { ...previous, ...change, styles: Object.fromEntries([...overridden, ...Object.entries(change.styles)]) });
    };
    for (const group of patch?.repeated ?? []) {
      const members = repeat.resolve(group.scope, element);
      const change = group.change;
      if (!members || Array.from(members.values()).some(node => {
        const children = source.sourceChildren(node);
        return change.text !== undefined && !areaTextNode(node) ||
          change.childOrder !== undefined && (children.length !== change.childOrder.length ||
            source.children(node).length !== children.length || children.some(child => child.parentElement !== node));
      })) {
        const primary = group.primaryFallback && repeat.resolveOne(group.scope, group.primary, element);
        if (primary && group.primaryFallback) add(primary, group.primaryFallback);
        continue;
      }
      for (const node of members.values()) add(node, change);
    }
    if (patch) add(element, { styles: patch.styles, ...(patch.text !== undefined && { text: patch.text }),
      ...(patch.childOrder && { childOrder: patch.childOrder }) });
    for (const [key, change] of Object.entries(patch?.nearby ?? {})) {
      const node = resolveNearbyArea(element, source, key);
      if (node) add(node, change);
    }
    for (const [node, render] of targets) {
      if (!edits.has(node)) render(undefined);
      if (!node.isConnected) targets.delete(node);
    }
    for (const [node, change] of edits) {
      let render = targets.get(node);
      if (!render) {
        render = createTarget(node, '-' + targetNumber++);
        targets.set(node, render);
      }
      render(change);
    }
    if (changed || (nextInteraction && !interaction)) {
      interactionConfig = nextInteraction;
      interaction = nextInteraction && installInlineEdit(element, { ...nextInteraction },
        key => resolveNearbyArea(element, source, key), areaTextNode, canTryInteraction);
    }
  }
  function resetInteraction(): void { interaction?.reset(); }
  return { apply, sheet, resetInteraction };
}
