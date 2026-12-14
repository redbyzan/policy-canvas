import { installInlineEdit } from './frame-inline-edit.mjs';
import { areaViewSource } from './frame-area-view.mjs';
import { areaSource, installAreaOrder } from './frame-area-order.mjs';
import { areaNeighborhood, resolveNearbyArea } from './frame-area-neighborhood.mjs';
import { installFrameCanvasPan } from './frame-canvas-pan.mjs';
import { areaTranslateParts } from './composer-edit.mjs';
import { areaColorTokens } from './frame-color-tokens.mjs';
import { bindAreaDrag } from './frame-drag.mjs';
import { installAreaResize } from './frame-resize.mjs';
import { reviewBridgeSelectionSource } from './review-bridge-selection.mjs';

export const isolatedStorage = `<script>(() => {
  for (const name of ['localStorage', 'sessionStorage']) {
    const values = new Map();
    const storage = {
      get length() { return values.size; },
      getItem(key) { return values.get(String(key)) ?? null; },
      setItem(key, value) { values.set(String(key), String(value)); },
      removeItem(key) { values.delete(String(key)); },
      key(index) { return [...values.keys()][index] ?? null; },
      clear() { values.clear(); },
    };
    Object.defineProperty(window, name, { value: storage });
  }
})();</script>`;

export const canvasZoomBridge = `<script>(() => {
  if (window === parent) return;
  const origin = new URL(location.href).origin;
  (${installFrameCanvasPan.toString()})(origin);
  addEventListener('wheel', event => {
    if (!(event.ctrlKey || event.metaKey) || !event.deltaY || !innerWidth || !innerHeight) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1;
    parent.postMessage({ type: 'policy-canvas:zoom-wheel', deltaY: event.deltaY * unit,
      x: event.clientX / innerWidth, y: event.clientY / innerHeight }, origin);
  }, { capture: true, passive: false });
})();</script>`;

export function frameScript(config) {
  const settings = JSON.stringify(config).replaceAll('<', '\\u003c');
  return `<script>(() => {
    const config = ${settings};
    let sent = false;
    let passed = false;
    let activeConversation;
    let observing = false;
    Object.defineProperty(window, 'unadChat', {
      configurable: true,
      set(bridge) {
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
    function check() {
      if (!sent || passed || !observing) return;
      if (document.querySelector('#history-title')?.textContent?.trim() !== activeConversation) return;
      const items = [...document.querySelectorAll('#history-messages article[data-role], #followups article[data-role]')];
      const message = items.at(-2)?.querySelector('.live-message-body')?.textContent.trim();
      const answer = items.at(-1)?.querySelector('.live-message-body')?.textContent.trim();
      const complete = document.querySelector('#policy-demo-complete');
      if (items.at(-2)?.dataset.role === 'user' && items.at(-1)?.dataset.role === 'assistant' &&
          message === config.sample && answer?.endsWith(config.expectedAnswer) && complete?.disabled) {
        passed = true;
        parent.postMessage({ type: 'policy-canvas:pass', token: config.token }, '*');
      }
    }
    addEventListener('DOMContentLoaded', () => {
      observing = true;
      new MutationObserver(check).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
      check();
    });
  })();</script>`;
}
function areaTextNode(element) {
  if (element.matches('script, style, noscript, template')) return;
  const nodes = [...element.childNodes].filter(node => node.nodeType === Node.TEXT_NODE);
  const content = nodes.filter(node => node.data.trim());
  if (content.length === 1) return content[0];
  if (!content.length && nodes.length === 1 && !element.childElementCount) return nodes[0];
}

function areaMetrics(element, areaTextNode) {
  const style = getComputedStyle(element);
  const properties = ['display', 'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height', 'box-sizing',
    'margin', 'padding', 'gap', 'position', 'align-items', 'justify-content', 'font-family', 'font-size', 'font-weight',
    'line-height', 'color', 'background-color', 'border', 'border-radius', 'box-shadow', 'text-align', 'fill', 'stroke',
    'flex-direction', 'flex-wrap', 'top', 'left', 'translate', 'align-self', 'padding-inline', 'padding-block',
    'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'border-top-width', 'border-top-style', 'border-top-color'];
  const box = element.getBoundingClientRect();
  return {
    computed: Object.fromEntries(properties.map(name => [name, style.getPropertyValue(name)])),
    directText: areaTextNode(element)?.data.slice(0, 1000),
    childCount: element.childElementCount,
    parentDisplay: element.parentElement ? getComputedStyle(element.parentElement).display : '',
    size: { width: box.width, height: box.height },
  };
}

export function htmlSectionPicker(rules, inspect = false, activeSelector, liveEdits) {
  const config = JSON.stringify(rules.map(({ selector, label }) => ({ selector, label }))).replaceAll('<', '\\u003c');
  return `<style>[data-policy-canvas-pick]{outline:1px dashed var(--pc-region-accent,#7188a5);outline-offset:-2px;cursor:pointer}
    [data-policy-canvas-area]{outline:2px solid var(--pc-region-accent,#7188a5);outline-offset:-2px}
    [data-policy-canvas-draft-area]:not([data-policy-canvas-area]){
      outline:2px dashed var(--pc-region-accent,#4778b0);outline-offset:-2px}
    [data-policy-canvas-progress]{all:initial;position:fixed;z-index:2147483647;pointer-events:none;box-sizing:border-box;
      border:2px solid #347ed0;border-radius:5px;background:rgb(56 139 230 / 13%);box-shadow:0 0 0 2px rgb(255 255 255 / 85%)}
    [data-policy-canvas-progress][hidden]{display:none!important}
    [data-policy-canvas-progress]::before{content:"";position:absolute;inset:0;border-radius:inherit;
      background:linear-gradient(125deg,transparent 27%,rgb(92 165 255 / 26%) 43%,rgb(255 255 255 / 64%) 50%,transparent 65%);
      background-size:245% 100%;animation:pc-area-sweep 1.25s linear infinite}
    [data-policy-canvas-progress] b{all:initial;position:absolute;inset:auto 0 100% auto;margin-bottom:4px;padding:4px 8px;
      border-radius:5px;background:#164679;color:#fff;font:650 13px/1.35 system-ui,sans-serif;white-space:nowrap}
    @keyframes pc-area-sweep{from{background-position:100% center}to{background-position:0 center}}
    @media(prefers-reduced-motion:reduce){[data-policy-canvas-progress]::before{animation:none;background:none}}</style><script>(() => {
    const rules = ${config};
    const inspect = ${inspect};
    let selecting = inspect;
    const origin = new URL(location.href).origin;
    const semantic = '[data-section], [data-slide], [data-a2ui-component], header, nav, aside, section, article, form, footer, details,' +
      ' [role="region"], [role="tabpanel"], [role="log"], [role="toolbar"], [role="complementary"]';
    const sections = [semantic, ...rules.map(rule => rule.selector)].join(', ');
    const interactive = 'a[href], button, input, select, textarea, label, summary, [contenteditable], [role="button"], [role="link"]';
    const names = { article: '카드', section: '섹션', div: '영역', ul: '목록', li: '목록 항목', header: '헤더', nav: '탐색', main: '본문', aside: '사이드 패널', form: '입력 양식', footer: '하단 영역' };
    const areaTextNode = ${areaTextNode.toString()};
    const activeSelector = ${JSON.stringify(activeSelector ?? null).replaceAll('<', '\\u003c')};
    const areaMetrics = ${areaMetrics.toString()};
    const areaNeighborhood = ${areaNeighborhood.toString()};
    const areaColorTokens = ${areaColorTokens.toString()};
    ${reviewBridgeSelectionSource}
    const source = (${areaSource.toString()})();
    let picked;
    let point;
    ${liveEdits ? liveAreaEditingSource(liveEdits) : ''}
    function prepareKeyboardSelection() {
      for (const element of document.querySelectorAll(sections)) {
        if (!element.hasAttribute('tabindex')) {
          element.tabIndex = 0;
          element.setAttribute('data-policy-canvas-tab-stop', '');
        }
      }
    }
    function setInspect(value) {
      if (selecting === value) return;
      selecting = value;
      if (selecting) prepareKeyboardSelection();
      else for (const element of document.querySelectorAll('[data-policy-canvas-tab-stop]')) {
        element.removeAttribute('data-policy-canvas-tab-stop');
        if (element.tabIndex === 0) element.removeAttribute('tabindex');
      }
    }
    const clear = () => {
      picked = undefined;
      for (const element of document.querySelectorAll('[data-policy-canvas-area]')) {
        element.removeAttribute('data-policy-canvas-area');
      }
    };

    function elementPath(element) {
      if (!element.isConnected) return;
      if (element === document.documentElement) return 'html';
      const path = [];
      for (let node = element; node && node !== document.documentElement; node = node.parentElement) {
        const id = /^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(node.id) && '#' + node.id;
        if (id && document.querySelectorAll(id).length === 1) {
          path.unshift(id);
          break;
        }
        const index = source.sourceChildren(node.parentElement).filter(sibling => sibling.localName === node.localName).indexOf(node) + 1;
        if (index < 1) return;
        path.unshift(CSS.escape(node.localName) + ':nth-of-type(' + index + ')');
      }
      while (path.length > 1 && path.join(' > ').length > 600) path.shift();
      const selector = path.join(' > ');
      const matches = selector && selector.length <= 600 ? source.find(selector) : [];
      if (matches.length === 1 && matches[0] === element) return selector;
    }

    function pick(event) {
      if (${Boolean(liveEdits)} && restoringAreaView) return;
      if (source.consumeDragClick(event)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if (!(event.target instanceof Element) || event.target.closest('[data-policy-canvas-editor-handle]')) return;
      if (${Boolean(liveEdits)} && selecting && document.querySelector('[data-policy-canvas-working]')) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if (!selecting && event.target.closest(interactive)) return;
      const section = event.target.closest(sections);
      selectAtEvent(selecting ? event.target : section?.getClientRects().length ? section : event.target, event);
    }

    function pickViewButton(event) {
      if ((${Boolean(liveEdits)} && restoringAreaView) || event.defaultPrevented || !(event.target instanceof Element)) return;
      const button = event.target.closest(interactive);
      if (button instanceof HTMLButtonElement && (button.type === 'button' || !button.form) &&
          !button.matches(':disabled, [aria-disabled="true"], [popovertarget], [commandfor]')) {
        selectAtEvent(button, event);
      }
    }

    function selectAtEvent(element, event) {
      const cssPath = elementPath(element);
      if (!cssPath || (!selecting && element.matches('html, body')) || !element.getClientRects().length) return;
      if (selecting) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      const box = element.getBoundingClientRect();
      const x = event.detail ? event.clientX : Math.min(innerWidth, Math.max(0, box.left + box.width / 2));
      const y = event.detail ? event.clientY : Math.min(innerHeight, Math.max(0, box.top + box.height / 2));
      select(element, cssPath, { x: x / innerWidth, y: y / innerHeight });
    }

    function areaDetails(element, cssPath) {
      const rule = rules.find(item => element.matches(item.selector) && document.querySelectorAll(item.selector).length === 1);
      let bridge;
      try { bridge = globalThis.policyCanvasReviewBridge?.inspect?.(element); }
      catch { /* The registered HTML picker can describe the element on its own. */ }
      const tagName = element.localName;
      const compact = value => value?.replace(/\\s+/g, ' ').trim().slice(0, 120);
      const directText = areaTextNode(element);
      const label = [rule?.label, element.getAttribute('aria-label'), element.getAttribute('data-section'),
        element.getAttribute('placeholder'), element.getAttribute('alt'),
        element.matches(interactive) ? element.textContent : directText?.data,
        element.querySelector(':scope > :is(h1, h2, h3)')?.textContent,
        tagName === 'article' && element.querySelector('strong, p')?.textContent,
        Object.hasOwn(names, tagName) ? names[tagName] : '선택한 요소'].filter(Boolean).map(compact).find(Boolean);
      const described = describeReviewElement(element, cssPath, label);
      const style = getComputedStyle(element);
      const owner = element.closest('[data-a2ui-component], [data-ui-component], [data-component-id], [data-component]');
      const component = {
        id: owner?.getAttribute('data-a2ui-component') ?? owner?.getAttribute('data-ui-component') ??
          owner?.getAttribute('data-component-id') ?? owner?.getAttribute('data-component'),
        variant: element.getAttribute('data-variant') ?? owner?.getAttribute('data-variant'),
        classes: [...element.classList].slice(0, 12),
      };
      const tokens = Object.fromEntries(Array.from(style).filter(name => name.startsWith('--') && !name.startsWith('--pc-trace-')).slice(0, 160)
        .map(name => [name, style.getPropertyValue(name).trim()]).filter(([, value]) => value && value.length <= 180));
      return { label,
        ${liveEdits ? 'view: captureAreaView(element, elementPath),' : ''}
        htmlContext: { ...areaMetrics(element, areaTextNode), neighborhood: areaNeighborhood(element, source, areaTextNode),
          colorTokens: areaColorTokens(element), tokens, component, editableText: Boolean(directText), hasParent: Boolean(element.parentElement) },
        anchor: { ...bridge?.anchor, ...described.anchor },
        section: bridge?.section ?? described.section };
    }
    function select(element, cssPath, position, reviewImportId) {
      const details = areaDetails(element, cssPath);
      clear();
      picked = element;
      point = position;
      element.setAttribute('data-policy-canvas-area', '');
      parent.postMessage({ type: 'policy-canvas:area', ...details, reviewImportId, point: position }, origin);
    }
    if (inspect) addEventListener('DOMContentLoaded', () => {
      if (activeSelector) {
        picked = source.find(activeSelector)[0];
        point = { x: .5, y: .5 };
      }
      prepareKeyboardSelection();
      for (const { selector } of rules) {
        const elements = document.querySelectorAll(selector);
        if (elements.length === 1) elements[0].setAttribute('data-policy-canvas-pick', '');
      }
    }, { once: true });
    addEventListener('click', pick, true);
    addEventListener('keydown', event => { if (selecting && ['Enter', ' '].includes(event.key)) pick(event); }, true);
    // Let the preview handle its own button clicks before offering screen editing.
    addEventListener('click', event => { if (!selecting) pickViewButton(event); });
    addEventListener('message', event => {
      if (event.source !== parent || event.origin !== origin) return;
      if (event.data?.type === 'policy-canvas:area-clear') clear();
      if (${Boolean(liveEdits)} && event.data?.type === 'policy-canvas:inspect-mode') setInspect(event.data.active === true);
      if (event.data?.type === 'policy-canvas:area-parent' && picked?.parentElement) {
        const element = picked.parentElement;
        const cssPath = elementPath(element);
        if (cssPath) select(element, cssPath, point);
      }
      if (selecting && event.data?.type === 'policy-canvas:review-import') {
        const { anchor, reviewImportId } = event.data;
        const element = resolveReviewAnchor(anchor);
        const cssPath = element && elementPath(element);
        if (!cssPath) {
          parent.postMessage({ type: 'policy-canvas:review-import-miss', reviewImportId }, origin);
          return;
        }
        element.scrollIntoView({ block: 'center', inline: 'nearest' });
        const box = element.getBoundingClientRect();
        const position = { x: Math.min(1, Math.max(0, (box.left + box.width / 2) / innerWidth)),
          y: Math.min(1, Math.max(0, (box.top + box.height / 2) / innerHeight)) };
        select(element, cssPath, position, reviewImportId);
      }
    });

  })();</script>`;
}


const htmlAreaPatchSource = `      const sheetElement = document.createElement('style');
      document.head.append(sheetElement);
      const sheet = sheetElement.sheet;
      function createTarget(node, key) {
        const marker = config.component + key;
        // Legacy adapters still match their original marker by exact value.
        const attribute = 'data-policy-canvas-area-changes';
        const markers = new Set(node.getAttribute(attribute)?.split(' ') ?? []);
        markers.add(marker);
        node.setAttribute(attribute, [...markers].join(' '));
        const rule = sheet.insertRule('[' + attribute + '~="' + CSS.escape(marker) +
          '"]:is(*,#pc-area#pc-area#pc-area#pc-area){}', sheet.cssRules.length);
        const style = sheet.cssRules[rule].style;
        const textNode = areaTextNode(node);
        let originalText;
        let appliedText;
        let originalOrder;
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
            if (textNode.data === appliedText) textNode.data = originalText;
            appliedText = undefined;
          }
        };
      }
      const applySelected = createTarget(element, '');
      const nearby = new Map();
      let interaction;
      let interactionConfig;
      function apply(patch) {
        const nextInteraction = patch?.interaction;
        const changed = JSON.stringify(interactionConfig) !== JSON.stringify(nextInteraction);
        if (changed) interaction?.dispose();
        applySelected(patch);
        const changes = patch?.nearby ?? {};
        for (const [key, change] of Object.entries(changes)) {
          if (!nearby.has(key)) {
            const node = resolveNearbyArea(element, source, key);
            if (!node) continue;
            nearby.set(key, createTarget(node, '-' + key));
          }
          nearby.get(key)(change);
        }
        for (const [key, applyChange] of nearby) if (!Object.hasOwn(changes, key)) applyChange(undefined);
        if (changed || (nextInteraction && !interaction)) {
          interactionConfig = nextInteraction;
          interaction = nextInteraction && installInlineEdit(element, nextInteraction,
            key => resolveNearbyArea(element, source, key), areaTextNode, canTryInteraction);
        }
      }
      function resetInteraction() { interaction?.reset(); }`;

function liveAreaEditingSource(edits) {
  const saved = JSON.stringify(edits).replaceAll('<', '\\u003c');
  return `
    ${areaViewSource}
    let restoringAreaView = false;
    const appliedEdits = new Map(${saved}.map(edit => [edit.component, edit]));
    const appliedTargets = new Map();
    const resolveNearbyArea = ${resolveNearbyArea.toString()};
    const installInlineEdit = ${installInlineEdit.toString()};
    const canTryInteraction = () => !selecting && !restoringAreaView;
    const bindDrag = ${bindAreaDrag.toString()};
    const installOrder = ${installAreaOrder.toString()};
    const installResize = ${installAreaResize.toString()};
    const translateParts = ${areaTranslateParts.toString()};
    const notify = (type, fields = {}) => parent.postMessage({ type, ...fields }, origin);
    const editors = new WeakMap();
    let activeEditor;
    let pausedDraft;
    let pausedTarget;
    let pausedVisible;
    let cancelResume;
    let progressElement;
    let progressOverlay;
    const progressBounds = new ResizeObserver(positionProgress);
    addEventListener('resize', positionProgress);
    addEventListener('scroll', positionProgress, { capture: true, passive: true });

    function editorFor(element, config) {
      let components = editors.get(element);
      if (!components) editors.set(element, components = new Map());
      if (components.has(config.component)) return components.get(config.component);
${htmlAreaPatchSource}
      const editor = { element, apply, sheet, resetInteraction };
      components.set(config.component, editor);
      return editor;
    }

    function getControls(editor, component) {
      if (editor.controls) return editor.controls;
      const { element, apply, sheet } = editor;
      sheet.insertRule('[data-policy-canvas-move-item], [data-policy-canvas-reorder-item] { touch-action: none !important; }');
      sheet.insertRule(':is([data-policy-canvas-move-item], [data-policy-canvas-reorder-item]) *, ' +
        '[data-policy-canvas-move-item], [data-policy-canvas-reorder-item] { cursor: grab !important; }');
      const order = installOrder(element, source, bindDrag, childOrder =>
        notify('policy-canvas:edit-order', { component, childOrder }));
      const geometry = installResize(element, source, bindDrag, target => !order.itemAt(target), apply,
        (action, values) => notify('policy-canvas:edit-' + action, { component, ...values }), translateParts);
      return editor.controls = (patch, resizable, reorderable) => {
        order.cancel();
        geometry.cancel();
        geometry.update(patch, resizable);
        return order.update(reorderable);
      };
    }

    function deactivate() {
      activeEditor?.controls?.(activeEditor.patch, false, false);
      activeEditor = undefined;
    }

    function positionProgress() {
      if (!progressOverlay) return;
      const bounds = progressElement?.isConnected && progressElement.getBoundingClientRect();
      progressOverlay.hidden = !(bounds?.width && bounds.height);
      if (progressOverlay.hidden) return;
      progressOverlay.style.left = bounds.left + 'px';
      progressOverlay.style.top = bounds.top + 'px';
      progressOverlay.style.width = bounds.width + 'px';
      progressOverlay.style.height = bounds.height + 'px';
    }

    function showProgress(selector, status) {
      if (progressElement) {
        progressElement.removeAttribute('data-policy-canvas-working');
        progressBounds.unobserve(progressElement);
      }
      progressElement = undefined;
      if (status) {
        const element = picked?.isConnected && elementPath(picked) === selector ? picked
          : activeEditor?.selector === selector ? activeEditor?.element : undefined;
        if (element?.isConnected) {
          progressElement = element;
          progressElement.setAttribute('data-policy-canvas-working', '');
          if (!progressOverlay) {
            progressOverlay = document.createElement('span');
            progressOverlay.setAttribute('data-policy-canvas-progress', '');
            progressOverlay.setAttribute('data-policy-canvas-editor-handle', 'progress');
            progressOverlay.setAttribute('aria-hidden', 'true');
            progressOverlay.append(document.createElement('b'));
            document.body.append(progressOverlay);
          }
          progressOverlay.firstElementChild.textContent = status;
          progressBounds.observe(element);
        }
      }
      positionProgress();
    }

    function previewEffects(element, patch, applied) {
      const keys = new Set([null, ...Object.keys(patch?.nearby ?? {}), ...Object.keys(applied?.nearby ?? {})]);
      return Array.from(keys, key => {
        const node = key === null ? element : resolveNearbyArea(element, source, key);
        if (!node?.getClientRects().length) return null;
        const computed = getComputedStyle(node);
        if (computed.visibility === 'hidden') return null;
        const change = key === null ? patch : patch?.nearby?.[key];
        const base = key === null ? applied : applied?.nearby?.[key];
        const names = new Set([...Object.keys(change?.styles ?? {}), ...Object.keys(base?.styles ?? {})]);
        const box = node.getBoundingClientRect();
        return [box.x, box.y, box.width, box.height,
          ...Array.from(names, name => computed.getPropertyValue(name)),
          areaTextNode(node)?.data, node.getAttribute('data-policy-canvas-draft-interaction'), source.children(node).map(child => source.sourceChildren(node).indexOf(child))];
      });
    }

    function draftElement(draft) {
      const matches = typeof draft?.selector === 'string' ? source.find(draft.selector) : [];
      if (matches.length !== 1) return;
      const [node] = matches;
      if (pausedTarget?.element === node && pausedDraft?.component === draft.component) return node;
      const { tagName, stableId, stableAttributes, textQuote } = draft.anchor ?? {};
      if ((tagName && node.localName !== tagName) || !node.getClientRects().length) return;
      if (Object.entries(stableAttributes ?? {}).some(([name, value]) => node.getAttribute(name) !== value)) return;
      const expectedText = typeof textQuote === 'string' ? textQuote : textQuote?.exact;
      if (stableId) return node.id === stableId ? node : undefined;
      const knownQuotes = [expectedText, ...(draft.textQuotes ?? [])].filter(Boolean);
      const applied = appliedTargets.get(draft.component);
      if (!knownQuotes.length || knownQuotes.includes(quote(node.innerText ?? node.textContent)) ||
          (applied?.element === node && knownQuotes.includes(applied.baselineQuote))) return node;
    }

    function openDraftView(draft) {
      if (!draft || draftElement(draft)) return;
      restoringAreaView = true;
      try {
        if (draft.view) restoreAreaView(draft.view, source);
        else recoverLegacyAreaView(draft, source, draftElement);
      } finally {
        restoringAreaView = false;
      }
    }

    function clearPausedDraft(keepPreview) {
      if (pausedTarget) {
        pausedTarget.resetInteraction();
        pausedTarget.element.removeAttribute('data-policy-canvas-draft-area');
        if (!keepPreview && pausedTarget.element.isConnected) pausedTarget.apply(pausedDraft.applied);
      }
      pausedTarget = pausedDraft = pausedVisible = undefined;
    }

    function restorePausedDraft(repaint = false) {
      if (!pausedDraft) return;
      const target = draftElement(pausedDraft);
      if (pausedTarget && pausedTarget.element !== target) {
        pausedTarget.element.removeAttribute('data-policy-canvas-draft-area');
        if (pausedTarget.element.isConnected) pausedTarget.apply(pausedDraft.applied);
        pausedTarget = undefined;
      }
      if (target && (repaint || !pausedTarget)) {
        pausedTarget = editorFor(target, pausedDraft);
        pausedTarget.apply(pausedDraft.patch ?? pausedDraft.applied);
        target.toggleAttribute('data-policy-canvas-draft-area', Boolean(pausedDraft.patch));
      }
      const visible = Boolean(target);
      if (pausedVisible !== visible) {
        pausedVisible = visible;
        notify('policy-canvas:area-draft-visible', { visible });
      }
    }

    function pauseDraft(draft, target, restoreView = false) {
      if (!draft || pausedDraft?.component !== draft.component) clearPausedDraft(false);
      pausedDraft = draft;
      if (target?.component === draft?.component) pausedTarget = target;
      if (restoreView) {
        openDraftView(draft);
        // A newly mounted Canvas frame may not have layout until the next paint.
        requestAnimationFrame(() => {
          if (draft !== pausedDraft) return;
          restorePausedDraft();
          const target = pausedTarget?.element;
          const bounds = target?.getBoundingClientRect();
          if (bounds && (bounds.bottom > innerHeight || bounds.top < 0 || bounds.right > innerWidth || bounds.left < 0)) {
            target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          }
        });
      }
      restorePausedDraft(true);
    }

    // The registered prototype can render these nodes later when the user switches tabs.
    function restoreAppliedEdits() {
      for (const edit of appliedEdits.values()) {
        const prior = appliedTargets.get(edit.component);
        if (prior?.element.isConnected) continue;
        prior?.sheet.ownerNode?.remove();
        appliedTargets.delete(edit.component);
        const matches = source.find(edit.selector);
        if (matches.length !== 1) continue;
        const [element] = matches;
        const editor = editorFor(element, edit);
        editor.baselineQuote = quote(element.innerText ?? element.textContent);
        editor.apply(edit.patch);
        appliedTargets.set(edit.component, editor);
      }
    }

    addEventListener('DOMContentLoaded', () => {
      function refreshEdits() {
        restoreAppliedEdits();
        restorePausedDraft();
      }
      const observer = new MutationObserver(refreshEdits);
      observer.observe(document.body, { subtree: true, childList: true });
      requestAnimationFrame(refreshEdits);
    }, { once: true });

    function openLiveEdit(data, restore = true) {
      cancelResume?.();
      const { selector, component, resume } = data;
      if (restore && resume) openDraftView(resume);
      const matches = typeof selector === 'string' ? source.find(selector) : [];
      const target = resume ? draftElement(resume) : picked;
      if (!/^[a-z][a-z0-9_-]*$/.test(component) || !target?.isConnected || matches.length !== 1 || matches[0] !== target) {
        if (restore && resume?.view?.length) {
          const finish = () => openLiveEdit(data, false);
          const observer = new MutationObserver(() => { if (draftElement(resume)) finish(); });
          observer.observe(document.body, { childList: true, subtree: true });
          const timer = setTimeout(finish, 1500);
          cancelResume = () => {
            clearTimeout(timer);
            observer.disconnect();
            cancelResume = undefined;
          };
        } else notify('policy-canvas:edit-unavailable');
        return;
      }
      deactivate();
      clearPausedDraft(pausedDraft?.component === component);
      activeEditor = editorFor(target, data);
      activeEditor.selector = selector;
      activeEditor.component = component;
      picked = target;
      if (resume) {
        target.setAttribute('data-policy-canvas-area', '');
        const bounds = target.getBoundingClientRect();
        point = { x: (bounds.left + bounds.width / 2) / innerWidth, y: (bounds.top + bounds.height / 2) / innerHeight };
      }
      setInspect(true);
      notify('policy-canvas:edit-selected', { component, ...(resume && { area: areaDetails(target, selector) }) });
    }

    addEventListener('message', event => {
      if (event.source !== parent || event.origin !== origin) return;
      const data = event.data;
      if (data?.type === 'policy-canvas:area-progress') showProgress(data.selector, data.status);
      if (data?.type === 'policy-canvas:area-draft' && !activeEditor) pauseDraft(data.draft, undefined, data.restoreView === true);
      if (data?.type === 'policy-canvas:live-edit-open') openLiveEdit(data);
      if (data?.type === 'policy-canvas:live-edit-close') {
        cancelResume?.();
        const previous = activeEditor;
        deactivate();
        if (data.draft) pauseDraft(data.draft, previous);
        else if (Object.hasOwn(data, 'applied')) previous?.apply(data.applied);
        showProgress();
        clear();
        setInspect(data.inspect === true);
      }
      if (data?.type === 'policy-canvas:edit-patch' && activeEditor) {
        const { component, apply, element } = activeEditor;
        if (!element.isConnected) {
          if (data.verify) notify('policy-canvas:preview-result', { component, check: data.verify, changed: false });
          return;
        }
        activeEditor.controls?.(activeEditor.patch, false, false);
        let before;
        let previousPreview;
        if (data.verify) {
          const measure = () => JSON.stringify(previewEffects(element, data.patch, data.applied));
          if (data.comparePrevious) previousPreview = measure();
          apply(data.applied);
          before = measure();
          apply(data.patch);
          const after = measure();
          notify('policy-canvas:preview-result', { component, check: data.verify, changed: before !== after,
            changedSinceRequest: previousPreview === undefined ? undefined : previousPreview !== after });
        } else apply(data.patch);
        activeEditor.patch = data.patch;
        if (data.applied) {
          appliedEdits.set(component, { component, selector: activeEditor.selector, patch: data.applied });
          appliedTargets.set(component, activeEditor);
        } else {
          appliedEdits.delete(component);
          appliedTargets.delete(component);
        }
        const resizable = data.resizable === true;
        const reorderable = (activeEditor.controls || resizable || data.reorderable)
          ? getControls(activeEditor, component)(data.patch, resizable, data.reorderable === true)
          : false;
        notify('policy-canvas:edit-metrics', { component, metrics: {
          ...areaMetrics(element, areaTextNode), neighborhood: areaNeighborhood(element, source, areaTextNode),
          colorTokens: areaColorTokens(element), reorderable,
        } });
      }
    });
  `;
}

export function htmlAreaEditFrame(rule, patch, interactive = false, highlight = false) {
  // Keep the exact adapter bytes referenced by existing workflow artifacts.
  if (!interactive && !patch?.nearby && !patch?.interaction) return legacyHtmlAreaEditFrame(rule, patch, interactive, highlight);
  const config = JSON.stringify({ selector: rule.selector, component: rule.component, patch, interactive, highlight })
    .replaceAll('<', '\\u003c');
  return `<script>(() => {
    const config = ${config};
    const areaMetrics = ${areaMetrics.toString()};
    const areaNeighborhood = ${areaNeighborhood.toString()};
    const resolveNearbyArea = ${resolveNearbyArea.toString()};
    const installInlineEdit = ${installInlineEdit.toString()};
    const canTryInteraction = () => !config.interactive;
    const areaColorTokens = ${areaColorTokens.toString()};
    const origin = new URL(location.href).origin;
    const notify = (type, fields = {}) => parent.postMessage({ type, ...fields }, origin);
    const areaTextNode = ${areaTextNode.toString()};
    const source = (${areaSource.toString()})();
    addEventListener('DOMContentLoaded', () => requestAnimationFrame(() => {
      const matches = source.find(config.selector);
      if (matches.length !== 1) {
        if (config.interactive) notify('policy-canvas:edit-unavailable');
        return;
      }
      const element = matches[0];
${htmlAreaPatchSource}
      if (config.patch) apply(config.patch);
      if (!config.interactive) return;
      if (config.highlight) element.setAttribute('data-policy-canvas-area', '');
      const colorTokens = areaColorTokens(element);
      sheet.insertRule('[data-policy-canvas-move-item], [data-policy-canvas-reorder-item] { touch-action: none !important; }');
      sheet.insertRule(':is([data-policy-canvas-move-item], [data-policy-canvas-reorder-item]) *, ' +
        '[data-policy-canvas-move-item], [data-policy-canvas-reorder-item] { cursor: grab !important; }');
      const bindDrag = ${bindAreaDrag.toString()};
      const order = (${installAreaOrder.toString()})(element, source, bindDrag, childOrder =>
        notify('policy-canvas:edit-order', { component: config.component, childOrder }));
      const geometry = (${installAreaResize.toString()})(element, source, bindDrag, target => !order.itemAt(target), apply,
        (action, values) => notify('policy-canvas:edit-' + action, { component: config.component, ...values }),
        ${areaTranslateParts.toString()});
      addEventListener('message', event => {
        if (event.source === parent && event.origin === origin && event.data?.type === 'policy-canvas:edit-patch') {
          order.cancel();
          geometry.cancel();
          apply(event.data.patch);
          geometry.update(event.data.patch, event.data.resizable === true);
          const reorderable = order.update(event.data.reorderable === true);
          notify('policy-canvas:edit-metrics', { component: config.component, metrics: {
            ...areaMetrics(element, areaTextNode), neighborhood: areaNeighborhood(element, source, areaTextNode), colorTokens, reorderable,
          } });
        }
      });
      notify(config.highlight ? 'policy-canvas:edit-selected' : 'policy-canvas:edit-ready', { component: config.component });
    }), { once: true });
  })();</script>`;
}

function legacyHtmlAreaEditFrame(rule, patch, interactive = false, highlight = false) {
  const config = JSON.stringify({ selector: rule.selector, component: rule.component, patch, interactive, highlight })
    .replaceAll('<', '\\u003c');
  return `<script>(() => {
    const config = ${config};
    const areaMetrics = ${areaMetrics.toString()};
    const areaColorTokens = ${areaColorTokens.toString()};
    const origin = new URL(location.href).origin;
    const notify = (type, fields = {}) => parent.postMessage({ type, ...fields }, origin);
    const areaTextNode = ${areaTextNode.toString()};
    const source = (${areaSource.toString()})();
    addEventListener('DOMContentLoaded', () => requestAnimationFrame(() => {
      const matches = source.find(config.selector);
      if (matches.length !== 1) {
        if (config.interactive) notify('policy-canvas:edit-unavailable');
        return;
      }
      const element = matches[0];
      const textNode = areaTextNode(element);
      let originalText;
      let appliedText;
      const sheetElement = document.createElement('style');
      document.head.append(sheetElement);
      const sheet = sheetElement.sheet;
      // Give the selected-element rule priority over the screen's stylesheet.
      element.setAttribute('data-policy-canvas-edit-target', config.component);
      sheet.insertRule('[data-policy-canvas-edit-target="' + CSS.escape(config.component) + '"]:is(*,#pc-area#pc-area#pc-area#pc-area){}');
      const style = sheet.cssRules[0].style;
      function apply(patch) {
        style.cssText = '';
        for (const [property, value] of Object.entries(patch?.styles ?? {})) {
          if (CSS.supports(property, value)) style.setProperty(property, value, 'important');
        }
        source.apply(element, patch?.childOrder);
        if (!textNode?.isConnected) return;
        if (patch?.text !== undefined) {
          if (textNode.data !== appliedText) originalText = textNode.data;
          appliedText = patch.text;
          textNode.data = appliedText;
        } else if (appliedText !== undefined) {
          if (textNode.data === appliedText) textNode.data = originalText;
          appliedText = undefined;
        }
      }
      if (config.patch) apply(config.patch);
      if (!config.interactive) return;
      if (config.highlight) element.setAttribute('data-policy-canvas-area', '');
      const colorTokens = areaColorTokens(element);
      sheet.insertRule('[data-policy-canvas-move-item], [data-policy-canvas-reorder-item] { touch-action: none !important; }');
      sheet.insertRule(':is([data-policy-canvas-move-item], [data-policy-canvas-reorder-item]) *, ' +
        '[data-policy-canvas-move-item], [data-policy-canvas-reorder-item] { cursor: grab !important; }');
      const bindDrag = ${bindAreaDrag.toString()};
      const order = (${installAreaOrder.toString()})(element, source, bindDrag, childOrder =>
        notify('policy-canvas:edit-order', { component: config.component, childOrder }));
      const geometry = (${installAreaResize.toString()})(element, source, bindDrag, target => !order.itemAt(target), apply,
        (action, values) => notify('policy-canvas:edit-' + action, { component: config.component, ...values }),
        ${areaTranslateParts.toString()});
      addEventListener('message', event => {
        if (event.source === parent && event.origin === origin && event.data?.type === 'policy-canvas:edit-patch') {
          order.cancel();
          geometry.cancel();
          apply(event.data.patch);
          geometry.update(event.data.patch, event.data.resizable === true);
          const reorderable = order.update(event.data.reorderable === true);
          notify('policy-canvas:edit-metrics', { component: config.component, metrics: { ...areaMetrics(element, areaTextNode), colorTokens, reorderable } });
        }
      });
      notify(config.highlight ? 'policy-canvas:edit-selected' : 'policy-canvas:edit-ready', { component: config.component });
    }), { once: true });
  })();</script>`;
}

export function composerEditFrame(rule, viewSpacing, comparison = false, preselected = false, { passive = false } = {}) {
  const config = JSON.stringify(rule).replaceAll('<', '\\u003c');
  return `<style>
    [data-policy-canvas-select], [data-policy-canvas-area] { outline: 2px solid var(--pc-region-accent, #7188a5); outline-offset: 3px; }
    [data-policy-canvas-select] { cursor: pointer; }
    [data-policy-canvas-compare] { outline: 1px solid var(--pc-region-accent); outline-offset: 2px; }
  </style><script>(() => {
    const config = ${config};
    const viewSpacing = ${JSON.stringify(viewSpacing ?? null)};
    const comparison = ${comparison};
    const baselineSize = config.baselinePx ?? (config.baseline === 0 ? 0 : config.spacing[config.baseline]);
    let composer;
    let selecting = false;
    let originalValue = '';
    const origin = new URL(location.href).origin;
    const notify = (type, fields = {}) => parent.postMessage({ type, ...fields }, origin);
    function choose() {
      selecting = false;
      composer.removeAttribute('data-policy-canvas-select');
      if (originalTabIndex === null) composer.removeAttribute('tabindex');
      else composer.setAttribute('tabindex', originalTabIndex);
      notify('policy-canvas:edit-selected', { component: config.component });
    }
    let originalTabIndex;
    addEventListener('DOMContentLoaded', () => requestAnimationFrame(() => {
      if (config.selector) {
        const elements = document.querySelectorAll(config.selector);
        composer = elements.length === 1 ? elements[0] : null;
      } else {
        composer = document.getElementById(config.domId);
        if (composer?.getAttribute('data-a2ui-component') !== config.component) composer = null;
      }
      const style = composer && getComputedStyle(composer);
      if (!style || !composer.getClientRects().length ||
          style.getPropertyValue(config.property) !== baselineSize + 'px' ||
          (!config.automatic && !Object.entries(config.spacing).every(([token, size]) => style.getPropertyValue(token).trim() === size + 'px'))) {
        if (!${passive}) notify('policy-canvas:edit-unavailable');
        return;
      }
      const spacingValue = token => config.automatic && style.getPropertyValue(token).trim() !== config.spacing[token] + 'px'
        ? config.spacing[token] + 'px' : 'var(' + token + ')';
      if (${passive}) {
        if (viewSpacing) composer.style.setProperty(config.property, spacingValue(viewSpacing));
        return;
      }
      originalValue = composer.style.getPropertyValue(config.property);
      const originalPriority = composer.style.getPropertyPriority(config.property);
      originalTabIndex = composer.getAttribute('tabindex');
      addEventListener('message', event => {
        if (selecting || event.source !== parent || event.origin !== origin ||
            event.data?.type !== 'policy-canvas:edit-spacing') return;
        const { spacing } = event.data;
        if (spacing === null) {
          if (originalValue) composer.style.setProperty(config.property, originalValue, originalPriority);
          else composer.style.removeProperty(config.property);
        } else if (typeof spacing === 'string' && Object.hasOwn(config.spacing, spacing)) {
          composer.style.setProperty(config.property, spacingValue(spacing));
        } else return;
        if (comparison && getComputedStyle(composer).getPropertyValue(config.property) === (spacing === null ? baselineSize : config.spacing[spacing]) + 'px') {
          notify('policy-canvas:pm-compared', { version: spacing === null ? 'before' : 'after' });
        }
      });
      if (${preselected}) {
        composer.setAttribute('data-policy-canvas-area', '');
        notify('policy-canvas:edit-selected', { component: config.component });
        return;
      }
      if (viewSpacing || comparison) {
        if (viewSpacing) composer.style.setProperty(config.property, spacingValue(viewSpacing));
        if (comparison) composer.setAttribute('data-policy-canvas-compare', '');
        notify('policy-canvas:edit-ready');
        return;
      }
      selecting = true;
      composer.setAttribute('data-policy-canvas-select', '');
      composer.setAttribute('tabindex', '0');
      document.addEventListener('click', event => {
        if (!selecting || !composer.contains(event.target)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        choose();
      }, true);
      composer.addEventListener('keydown', event => {
        if (!selecting || event.target !== composer || !['Enter', ' '].includes(event.key)) return;
        event.preventDefault();
        choose();
      });
      notify('policy-canvas:edit-ready');
    }), { once: true });
  })();</script>`;
}

export function pmReviewFrame(withoutReply) {
  return `<style>#policy-demo-next,#policy-demo-complete,#policy-demo-guide-open { display: none !important; }</style>
    <script>(() => {
      const withoutReply = ${withoutReply};
      const origin = new URL(location.href).origin;
      const report = step => parent.postMessage({ type: 'policy-canvas:pm-step', step }, origin);
      const session = () => localStorage.getItem('unad-chat-experiment.session');
      let sentRow;
      let sentSession;
      let missingTimer;
      addEventListener('DOMContentLoaded', () => {
        const followups = document.querySelector('#followups');
        const complete = document.querySelector('#policy-demo-complete');
        if (!followups || !complete) return report('unavailable');
        const observer = new MutationObserver(() => {
          if (!sentRow) {
            sentRow = followups.querySelector('article[data-role="user"]');
            if (!sentRow) return;
            sentSession = session();
            report('sent');
            if (!withoutReply) setTimeout(() => {
              if (sentSession === session() && sentRow.isConnected) complete.click();
            }, 1250);
            missingTimer = setTimeout(() => {
              observer.disconnect();
              report('missing');
            }, 4200);
            return;
          }
          const rows = [...document.querySelectorAll('#history-messages article[data-role], #followups article[data-role]')];
          const message = rows.at(-2);
          const answer = rows.at(-1);
          if (!sentSession || session() !== sentSession || message?.dataset.role !== 'user' ||
              message.querySelector('.live-message-body')?.textContent !== sentRow.querySelector('.live-message-body')?.textContent ||
              answer?.dataset.role !== 'assistant' || answer.classList.contains('is-waiting') ||
              !answer.querySelector('.live-message-body')?.textContent.trim() || !complete.disabled) return;
          observer.disconnect();
          clearTimeout(missingTimer);
          report('answered');
        });
        observer.observe(followups, { childList: true, subtree: true, attributes: true, characterData: true });
        const history = document.querySelector('#history-messages');
        if (history) observer.observe(history, { childList: true, subtree: true, attributes: true, characterData: true });
        report('ready');
      }, { once: true });
    })();</script>`;
}
