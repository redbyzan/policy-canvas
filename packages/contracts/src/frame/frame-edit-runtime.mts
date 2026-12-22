import type { DesignEditRule, HtmlAreaPatch } from '../composer-edit.mjs';
import type { FrameCommand, MessagePayloadOnWire, ScreenFrameMessage } from '../frame-messages.mjs';
import type { AreaResizePatch } from './frame-resize.mjs';
import type { HtmlAreaEditConfig, HtmlAreaEditDeps } from './frame-runtime-types.mjs';

type FrameCommandOnWire = MessagePayloadOnWire<FrameCommand>;
export interface FrameScriptConfig { token: string; sample?: string; expectedAnswer?: string }
interface ChatResult { ok?: boolean }
interface ChatBridge {
  send(session: string, text: string, files?: unknown[]): Promise<ChatResult | undefined>;
}

// Every function below is serialized with Function.prototype.toString and runs inside an
// iframe, so each must use only its parameters and browser globals.

export function installIsolatedStorage(): void {
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    const values = new Map<string, string>();
    const storage = {
      get length() { return values.size; },
      getItem(key: unknown) { return values.get(String(key)) ?? null; },
      setItem(key: unknown, value: unknown) { values.set(String(key), String(value)); },
      removeItem(key: unknown) { values.delete(String(key)); },
      key(index: number) { return [...values.keys()][index] ?? null; },
      clear() { values.clear(); },
    };
    Object.defineProperty(window, name, { value: storage });
  }
}

export function installCanvasZoomBridge(installCanvasPan: (origin: string) => void): void {
  if (window === parent) return;
  const origin = new URL(location.href).origin;
  installCanvasPan(origin);
  addEventListener('wheel', event => {
    if (!(event.ctrlKey || event.metaKey) || !event.deltaY || !innerWidth || !innerHeight) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1;
    const message: ScreenFrameMessage = { type: 'policy-canvas:zoom-wheel', deltaY: event.deltaY * unit,
      x: event.clientX / innerWidth, y: event.clientY / innerHeight };
    parent.postMessage(message, origin);
  }, { capture: true, passive: false });
}

export function runFrameScript(config: FrameScriptConfig): void {
  let sent = false;
  let passed = false;
  let activeConversation: string | undefined;
  let observing = false;
  Object.defineProperty(window, 'unadChat', {
    configurable: true,
    set(bridge: ChatBridge) {
      const send = bridge.send.bind(bridge);
      bridge.send = async (session, text, files) => {
        if (session !== 'prototype-chat-a' || text !== config.sample || files?.length) return send(session, text, files);
        const selected = document.querySelector('#history-title')?.textContent?.trim();
        const result = await send(session, text, files);
        if (result?.ok && selected) {
          activeConversation = selected;
          sent = true;
          check();
        }
        return result;
      };
      Object.defineProperty(window, 'unadChat', { configurable: true, writable: true, value: bridge });
    },
  });
  function check(): void {
    if (!sent || passed || !observing) return;
    if (document.querySelector('#history-title')?.textContent?.trim() !== activeConversation) return;
    const items = [...document.querySelectorAll<HTMLElement>('#history-messages article[data-role], #followups article[data-role]')];
    const message = items.at(-2)?.querySelector('.live-message-body')?.textContent?.trim();
    const answer = items.at(-1)?.querySelector('.live-message-body')?.textContent?.trim();
    const complete = document.querySelector<HTMLButtonElement>('#policy-demo-complete');
    if (items.at(-2)?.dataset.role === 'user' && items.at(-1)?.dataset.role === 'assistant' &&
        message === config.sample && answer?.endsWith(String(config.expectedAnswer)) && complete?.disabled) {
      passed = true;
      const result: ScreenFrameMessage = { type: 'policy-canvas:pass', token: config.token };
      parent.postMessage(result, '*');
    }
  }
  addEventListener('DOMContentLoaded', () => {
    observing = true;
    new MutationObserver(check).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    check();
  });
}

export function runAppliedAreaEdit(config: HtmlAreaEditConfig,
  createSource: HtmlAreaEditDeps['areaSource'], areaTextNode: HtmlAreaEditDeps['areaTextNode']): void {
  const source = createSource();
  addEventListener('DOMContentLoaded', () => requestAnimationFrame(() => {
    const matches = source.find(config.selector);
    if (matches.length !== 1) return;
    const element = matches[0];
    const textNode = areaTextNode(element);
    const sheetElement = document.createElement('style');
    document.head.append(sheetElement);
    const sheet = sheetElement.sheet!;
    element.setAttribute('data-policy-canvas-edit-target', config.component);
    sheet.insertRule('[data-policy-canvas-edit-target="' + CSS.escape(config.component) + '"]:is(*,#pc-area#pc-area#pc-area#pc-area){}');
    const style = (sheet.cssRules[0] as CSSStyleRule).style;
    const patch = config.patch;
    if (!patch) return;
    for (const [property, value] of Object.entries(patch.styles ?? {})) {
      if (CSS.supports(property, value)) style.setProperty(property, value, 'important');
    }
    source.apply(element, patch.childOrder);
    if (textNode?.isConnected && patch.text !== undefined) textNode.data = patch.text;
  }), { once: true });
}

export function runHtmlAreaEdit(config: HtmlAreaEditConfig, deps: HtmlAreaEditDeps): void {
  const { areaTextNode, areaMetrics, areaNeighborhood, areaColorTokens } = deps;
  const canTryInteraction = (): boolean => !config.interactive;
  const origin = new URL(location.href).origin;
  const notify = (message: ScreenFrameMessage): void => parent.postMessage(message, origin);
  const source = deps.areaSource();
  const repeat = deps.areaRepeatTools(source, areaTextNode, deps.resolveNearbyArea);
  addEventListener('DOMContentLoaded', () => requestAnimationFrame(() => {
    const matches = source.find(config.selector);
    if (matches.length !== 1) {
      if (config.interactive) notify({ type: 'policy-canvas:edit-unavailable' });
      return;
    }
    const element = matches[0] as HTMLElement;
    const { apply, sheet } = deps.createAreaPatcher({ element, source, component: config.component, canTryInteraction }, deps);
    if (config.patch) apply(config.patch);
    if (!config.interactive) return;
    if (config.highlight) element.setAttribute('data-policy-canvas-area', '');
    const colorTokens = areaColorTokens(element);
    sheet.insertRule('[data-policy-canvas-move-item], [data-policy-canvas-reorder-item] { touch-action: none !important; }');
    sheet.insertRule(':is([data-policy-canvas-move-item], [data-policy-canvas-reorder-item]) *, ' +
      '[data-policy-canvas-move-item], [data-policy-canvas-reorder-item] { cursor: grab !important; }');
    const order = deps.installAreaOrder(element, source, deps.bindAreaDrag, childOrder =>
      notify({ type: 'policy-canvas:edit-order', component: config.component, childOrder }));
    const geometry = deps.installAreaResize(element, source, deps.bindAreaDrag, target => !order.itemAt(target), resizePatch => apply(resizePatch as HtmlAreaPatch | undefined),
      (action, values) => notify({ type: 'policy-canvas:edit-' + action, component: config.component, ...values } as ScreenFrameMessage),
      deps.translateParts);
    addEventListener('message', event => {
      const data = typeof event.data === 'object' && event.data !== null ? event.data as FrameCommandOnWire : undefined;
      if (event.source === parent && event.origin === origin && data?.type === 'policy-canvas:edit-patch') {
        const patch = data.patch as HtmlAreaPatch | null | undefined;
        if (typeof data.measurement === 'number') {
          const neighborhood = areaNeighborhood(element, source, areaTextNode);
          notify({ type: 'policy-canvas:edit-metrics', component: config.component, measurement: data.measurement,
            metrics: { ...areaMetrics(element, areaTextNode), neighborhood, repeatedAreas: repeat.measure(element, Object.keys(neighborhood)) } });
          return;
        }
        order.cancel();
        geometry.cancel();
        apply(patch);
        geometry.update(patch as AreaResizePatch | null | undefined ?? undefined, data.resizable === true);
        const reorderable = order.update(data.reorderable === true);
        const neighborhood = areaNeighborhood(element, source, areaTextNode);
        notify({ type: 'policy-canvas:edit-metrics', component: config.component, metrics: {
          ...areaMetrics(element, areaTextNode), neighborhood, repeatedAreas: repeat.measure(element, Object.keys(neighborhood)), colorTokens, reorderable,
        } });
      }
    });
    notify({ type: config.highlight ? 'policy-canvas:edit-selected' : 'policy-canvas:edit-ready', component: config.component });
  }), { once: true });
}

export interface ComposerEditConfig {
  config: DesignEditRule;
  viewSpacing: string | null;
  comparison: boolean;
  preselected: boolean;
  passive: boolean;
}

export function runComposerEdit({ config, viewSpacing, comparison, preselected, passive }: ComposerEditConfig): void {
  const baselineSize = config.baselinePx ?? (config.baseline === 0 ? 0 : config.spacing[config.baseline]);
  let composer: HTMLElement | null | undefined;
  let selecting = false;
  let originalValue = '';
  let originalTabIndex: string | null | undefined;
  const origin = new URL(location.href).origin;
  const notify = (message: ScreenFrameMessage): void => parent.postMessage(message, origin);
  function choose(target: HTMLElement): void {
    selecting = false;
    target.removeAttribute('data-policy-canvas-select');
    if (originalTabIndex === null) target.removeAttribute('tabindex');
    else target.setAttribute('tabindex', originalTabIndex as string);
    notify({ type: 'policy-canvas:edit-selected', component: config.component });
  }
  addEventListener('DOMContentLoaded', () => requestAnimationFrame(() => {
    if (config.selector) {
      const elements = document.querySelectorAll<HTMLElement>(config.selector);
      composer = elements.length === 1 ? elements[0] : null;
    } else {
      composer = config.domId === undefined ? null : document.getElementById(config.domId);
      if (composer?.getAttribute('data-a2ui-component') !== config.component) composer = null;
    }
    const target = composer;
    const style = target && getComputedStyle(target);
    if (!target || !style || !target.getClientRects().length ||
        style.getPropertyValue(config.property) !== baselineSize + 'px' ||
        (!config.automatic && !Object.entries(config.spacing).every(([token, size]) => style.getPropertyValue(token).trim() === size + 'px'))) {
      if (!passive) notify({ type: 'policy-canvas:edit-unavailable' });
      return;
    }
    const spacingValue = (token: string): string => config.automatic && style.getPropertyValue(token).trim() !== config.spacing[token] + 'px'
      ? config.spacing[token] + 'px' : 'var(' + token + ')';
    if (passive) {
      if (viewSpacing) target.style.setProperty(config.property, spacingValue(viewSpacing));
      return;
    }
    originalValue = target.style.getPropertyValue(config.property);
    const originalPriority = target.style.getPropertyPriority(config.property);
    originalTabIndex = target.getAttribute('tabindex');
    addEventListener('message', event => {
      const data = typeof event.data === 'object' && event.data !== null ? event.data as FrameCommandOnWire : undefined;
      if (selecting || event.source !== parent || event.origin !== origin || data?.type !== 'policy-canvas:edit-spacing') return;
      const { spacing } = data;
      if (spacing === null) {
        if (originalValue) target.style.setProperty(config.property, originalValue, originalPriority);
        else target.style.removeProperty(config.property);
      } else if (typeof spacing === 'string' && Object.hasOwn(config.spacing, spacing)) {
        target.style.setProperty(config.property, spacingValue(spacing));
      } else return;
      if (comparison && getComputedStyle(target).getPropertyValue(config.property) ===
          (spacing === null ? baselineSize : config.spacing[spacing as string]) + 'px') {
        notify({ type: 'policy-canvas:pm-compared', version: spacing === null ? 'before' : 'after' });
      }
    });
    if (preselected) {
      target.setAttribute('data-policy-canvas-area', '');
      notify({ type: 'policy-canvas:edit-selected', component: config.component });
      return;
    }
    if (viewSpacing || comparison) {
      if (viewSpacing) target.style.setProperty(config.property, spacingValue(viewSpacing));
      if (comparison) target.setAttribute('data-policy-canvas-compare', '');
      notify({ type: 'policy-canvas:edit-ready' });
      return;
    }
    selecting = true;
    target.setAttribute('data-policy-canvas-select', '');
    target.setAttribute('tabindex', '0');
    document.addEventListener('click', event => {
      if (!selecting || !(event.target instanceof Node) || !target.contains(event.target)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      choose(target);
    }, true);
    target.addEventListener('keydown', event => {
      if (!selecting || event.target !== target || !['Enter', ' '].includes(event.key)) return;
      event.preventDefault();
      choose(target);
    });
    notify({ type: 'policy-canvas:edit-ready' });
  }), { once: true });
}

export function runPmReview(withoutReply: boolean): void {
  const origin = new URL(location.href).origin;
  const report = (step: Extract<ScreenFrameMessage, { type: 'policy-canvas:pm-step' }>['step']): void =>
    parent.postMessage({ type: 'policy-canvas:pm-step', step } satisfies ScreenFrameMessage, origin);
  const session = (): string | null => localStorage.getItem('unad-chat-experiment.session');
  let sentRow: Element | null | undefined;
  let sentSession: string | null | undefined;
  let missingTimer: ReturnType<typeof setTimeout> | undefined;
  addEventListener('DOMContentLoaded', () => {
    const followups = document.querySelector('#followups');
    const complete = document.querySelector<HTMLButtonElement>('#policy-demo-complete');
    if (!followups || !complete) return report('unavailable');
    const observer = new MutationObserver(() => {
      if (!sentRow) {
        sentRow = followups.querySelector('article[data-role="user"]');
        if (!sentRow) return;
        sentSession = session();
        report('sent');
        if (!withoutReply) setTimeout(() => {
          if (sentSession === session() && sentRow?.isConnected) complete.click();
        }, 1250);
        missingTimer = setTimeout(() => {
          observer.disconnect();
          report('missing');
        }, 4200);
        return;
      }
      const rows = [...document.querySelectorAll<HTMLElement>('#history-messages article[data-role], #followups article[data-role]')];
      const message = rows.at(-2);
      const answer = rows.at(-1);
      if (!sentSession || session() !== sentSession || message?.dataset.role !== 'user' ||
          message.querySelector('.live-message-body')?.textContent !== sentRow.querySelector('.live-message-body')?.textContent ||
          answer?.dataset.role !== 'assistant' || answer.classList.contains('is-waiting') ||
          !answer.querySelector('.live-message-body')?.textContent?.trim() || !complete.disabled) return;
      observer.disconnect();
      clearTimeout(missingTimer);
      report('answered');
    });
    observer.observe(followups, { childList: true, subtree: true, attributes: true, characterData: true });
    const history = document.querySelector('#history-messages');
    if (history) observer.observe(history, { childList: true, subtree: true, attributes: true, characterData: true });
    report('ready');
  }, { once: true });
}
