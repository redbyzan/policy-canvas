import type { HtmlAreaPatch } from '../composer-edit.mjs';
import type { FrameCommand, FrameDraft, ScreenFrameMessage } from '../frame-messages.mjs';
import type { MessagePayloadOnWire } from '../frame-messages.mjs';
import type { AreaResizePatch } from './frame-resize.mjs';
import type { AreaGeometryHandle, AreaMetrics, AreaOrderHandle, AreaPatcher, PickerConfig, PickerDeps } from './frame-runtime-types.mjs';

type PickerDraft = FrameDraft;
type FrameCommandOnWire = MessagePayloadOnWire<FrameCommand>;
type AreaMessage = Extract<ScreenFrameMessage, { type: 'policy-canvas:area' }>;
type Controls = (patch: HtmlAreaPatch | null | undefined, resizable: boolean, reorderable: boolean) => boolean;
interface Editor extends AreaPatcher {
  element: HTMLElement;
  controls?: Controls;
  patch?: HtmlAreaPatch | null;
  selector?: string;
  component?: string;
  baselineQuote?: string;
}

// Serialized into the iframe with Function.prototype.toString. The picker and live editing share
// one closure (picked, point, selecting) and must reference only deps, config and browser globals.
export function runHtmlSectionPicker(config: PickerConfig, deps: PickerDeps): void {
  const { rules, inspect, activeSelector, liveEdits } = config;
  const { areaTextNode, areaMetrics, areaNeighborhood, areaColorTokens, reviewBridge, editing } = deps;
  const live = editing !== undefined && liveEdits !== null;
  const { quote, describeReviewElement, resolveReviewAnchor } = reviewBridge;
  let selecting = inspect;
  const origin = new URL(location.href).origin;
  const semantic = '[data-section], [data-slide], [data-a2ui-component], header, nav, aside, section, article, form, footer, details,' +
    ' [role="region"], [role="tabpanel"], [role="log"], [role="toolbar"], [role="complementary"]';
  const sections = [semantic, ...rules.map(rule => rule.selector)].join(', ');
  const interactive = 'a[href], button, input, select, textarea, label, summary, [contenteditable], [role="button"], [role="link"]';
  const names: Record<string, string> = { article: '카드', section: '섹션', div: '영역', ul: '목록', li: '목록 항목', header: '헤더',
    nav: '탐색', main: '본문', aside: '사이드 패널', form: '입력 양식', footer: '하단 영역' };
  const source = deps.areaSource();
  const repeat = deps.areaRepeatTools(source, areaTextNode, deps.resolveNearbyArea);
  function areaContext(element: Element) {
    const neighborhood = areaNeighborhood(element, source, areaTextNode);
    return { neighborhood, repeatedAreas: repeat.measure(element, Object.keys(neighborhood)) };
  }
  let picked: HTMLElement | undefined;
  let point: { x: number; y: number } | undefined;
  let restoringAreaView = false;
  const notify = (message: ScreenFrameMessage): void => parent.postMessage(message, origin);
  const commandOf = (value: unknown): FrameCommandOnWire | undefined =>
    typeof value === 'object' && value !== null && typeof (value as { type?: unknown }).type === 'string'
      ? value as FrameCommandOnWire : undefined;

  if (live) installLiveEditing(liveEdits, editing);

  function prepareKeyboardSelection(): void {
    for (const element of document.querySelectorAll<HTMLElement>(live ? 'main, ' + sections : sections)) {
      if (!element.hasAttribute('tabindex')) {
        element.tabIndex = 0;
        element.setAttribute('data-policy-canvas-tab-stop', '');
      }
    }
  }
  function setInspect(value: boolean): void {
    if (selecting === value) return;
    selecting = value;
    if (selecting) prepareKeyboardSelection();
    else {
      clear();
      for (const element of document.querySelectorAll<HTMLElement>('[data-policy-canvas-tab-stop]')) {
        element.removeAttribute('data-policy-canvas-tab-stop');
        if (element.tabIndex === 0) element.removeAttribute('tabindex');
      }
    }
  }
  const clear = (): void => {
    picked = undefined;
    for (const element of document.querySelectorAll('[data-policy-canvas-area]')) {
      element.removeAttribute('data-policy-canvas-area');
    }
  };

  function elementPath(element: Element): string | undefined {
    if (!element.isConnected) return;
    if (element === document.documentElement) return 'html';
    const path: string[] = [];
    for (let node: Element | null = element; node && node !== document.documentElement; node = node.parentElement) {
      const id = /^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(node.id) && '#' + node.id;
      if (id && document.querySelectorAll(id).length === 1) {
        path.unshift(id);
        break;
      }
      const current: Element = node;
      const index = source.sourceChildren(node.parentElement).filter(sibling => sibling.localName === current.localName).indexOf(node) + 1;
      if (index < 1) return;
      path.unshift(CSS.escape(node.localName) + ':nth-of-type(' + index + ')');
    }
    while (path.length > 1 && path.join(' > ').length > 600) path.shift();
    const selector = path.join(' > ');
    const matches = selector && selector.length <= 600 ? source.find(selector) : [];
    if (matches.length === 1 && matches[0] === element) return selector;
  }

  function pick(event: Event): void {
    if (live && restoringAreaView) return;
    if (source.consumeDragClick(event)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (live && !selecting) return;
    const target = event.target;
    if (!(target instanceof Element) || target.closest('[data-policy-canvas-editor-handle]')) return;
    if (live && selecting && document.querySelector('[data-policy-canvas-working]')) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (!selecting && target.closest(interactive)) return;
    const section = target.closest(sections);
    selectAtEvent(selecting ? target : section?.getClientRects().length ? section : target, event);
  }

  function pickViewButton(event: Event): void {
    const target = event.target;
    if ((live && restoringAreaView) || event.defaultPrevented || !(target instanceof Element)) return;
    const button = target.closest(interactive);
    if (button instanceof HTMLButtonElement && (button.type === 'button' || !button.form) &&
        !button.matches(':disabled, [aria-disabled="true"], [popovertarget], [commandfor]')) {
      selectAtEvent(button, event);
    }
  }

  function selectAtEvent(element: Element, event: Event): void {
    const cssPath = elementPath(element);
    if (!cssPath || (!selecting && element.matches('html, body')) || !element.getClientRects().length) return;
    if (selecting) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
    const box = element.getBoundingClientRect();
    const pointer = event instanceof MouseEvent && event.detail ? event : undefined;
    const x = pointer ? pointer.clientX : Math.min(innerWidth, Math.max(0, box.left + box.width / 2));
    const y = pointer ? pointer.clientY : Math.min(innerHeight, Math.max(0, box.top + box.height / 2));
    select(element, cssPath, { x: x / innerWidth, y: y / innerHeight });
  }

  function areaDetails(element: Element, cssPath: string): Omit<AreaMessage, 'type' | 'point' | 'region' | 'reviewImportId'> {
    const rule = rules.find(item => element.matches(item.selector) && document.querySelectorAll(item.selector).length === 1);
    let bridge: { anchor?: AreaMessage['anchor']; section?: object } | undefined;
    try {
      bridge = (globalThis as { policyCanvasReviewBridge?: { inspect?: (element: Element) => typeof bridge } })
        .policyCanvasReviewBridge?.inspect?.(element);
    } catch { /* The registered HTML picker can describe the element on its own. */ }
    const tagName = element.localName;
    const compact = (value: string | null | undefined): string | undefined => value?.replace(/\s+/g, ' ').trim().slice(0, 120);
    const directText = areaTextNode(element);
    const label = [rule?.label, element.getAttribute('aria-label'), element.getAttribute('data-section'),
      element.getAttribute('placeholder'), element.getAttribute('alt'),
      element.matches(interactive) ? element.textContent : directText?.data,
      element.querySelector(':scope > :is(h1, h2, h3)')?.textContent,
      tagName === 'article' && element.querySelector('strong, p')?.textContent,
      Object.hasOwn(names, tagName) ? names[tagName] : '선택한 요소'].filter(Boolean).map(value => compact(value as string)).find(Boolean);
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
      .map((name): [string, string] => [name, style.getPropertyValue(name).trim()]).filter(([, value]) => value && value.length <= 180));
    return { label,
      ...(live && { view: editing.areaView.captureAreaView(element, elementPath) }),
      htmlContext: { ...areaMetrics(element, areaTextNode), ...areaContext(element),
        colorTokens: areaColorTokens(element), tokens, component, editableText: Boolean(directText), hasParent: Boolean(element.parentElement) },
      anchor: { ...bridge?.anchor, ...described.anchor },
      section: bridge?.section ?? described.section };
  }
  function select(element: Element, cssPath: string, position: { x: number; y: number } | undefined, reviewImportId?: number): void {
    const details = areaDetails(element, cssPath);
    clear();
    picked = element as HTMLElement;
    point = position;
    element.setAttribute('data-policy-canvas-area', '');
    const box = element.getBoundingClientRect();
    const region = live && innerHeight ? {
      top: Math.max(0, Math.min(1, box.top / innerHeight)),
      bottom: Math.max(0, Math.min(1, box.bottom / innerHeight)),
    } : undefined;
    notify({ type: 'policy-canvas:area', ...details, reviewImportId, point: position, region });
  }

  function installLiveEditing(edits: NonNullable<PickerConfig['liveEdits']>, editorDeps: NonNullable<PickerDeps['editing']>): void {
    const appliedEdits = new Map(edits.map(edit => [edit.component, edit]));
    const appliedTargets = new Map<string, Editor>();
    const { restoreAreaView, recoverLegacyAreaView } = editorDeps.areaView;
    const canTryInteraction = (): boolean => !selecting && !restoringAreaView;
    const notifyEdit = (message: ScreenFrameMessage): void => notify(message);
    const editors = new WeakMap<Element, Map<string, Editor>>();
    let activeEditor: Editor | undefined;
    let pausedDraft: PickerDraft | undefined;
    let pausedTarget: Editor | undefined;
    let pausedVisible: boolean | undefined;
    let cancelResume: (() => void) | undefined;
    let progressElement: Element | undefined;
    let progressOverlay: HTMLElement | undefined;
    const progressBounds = new ResizeObserver(positionProgress);
    addEventListener('resize', positionProgress);
    addEventListener('scroll', positionProgress, { capture: true, passive: true });

    function editorFor(element: HTMLElement, editorConfig: { component?: string }): Editor {
      const id = String(editorConfig.component);
      let components = editors.get(element);
      if (!components) editors.set(element, components = new Map());
      const existing = components.get(id);
      if (existing) return existing;
      const patcher = editorDeps.createAreaPatcher({ element, source, component: id, canTryInteraction }, { areaTextNode, ...editorDeps });
      const editor: Editor = { element, ...patcher };
      components.set(id, editor);
      return editor;
    }

    function getControls(editor: Editor, component: string): Controls {
      if (editor.controls) return editor.controls;
      const { element, apply, sheet } = editor;
      sheet.insertRule('[data-policy-canvas-move-item], [data-policy-canvas-reorder-item] { touch-action: none !important; }');
      sheet.insertRule(':is([data-policy-canvas-move-item], [data-policy-canvas-reorder-item]) *, ' +
        '[data-policy-canvas-move-item], [data-policy-canvas-reorder-item] { cursor: grab !important; }');
      const order: AreaOrderHandle = editorDeps.installAreaOrder(element, source, editorDeps.bindAreaDrag, childOrder =>
        notifyEdit({ type: 'policy-canvas:edit-order', component, childOrder }));
      const geometry: AreaGeometryHandle = editorDeps.installAreaResize(element, source, editorDeps.bindAreaDrag, target => !order.itemAt(target), resizePatch => apply(resizePatch as HtmlAreaPatch | undefined),
        (action, values) => notifyEdit({ type: 'policy-canvas:edit-' + action, component, ...values } as ScreenFrameMessage),
        editorDeps.translateParts);
      return editor.controls = (patch, resizable, reorderable) => {
        order.cancel();
        geometry.cancel();
        geometry.update(patch as AreaResizePatch | null | undefined ?? undefined, resizable);
        return order.update(reorderable);
      };
    }

    function deactivate(): void {
      activeEditor?.controls?.(activeEditor.patch, false, false);
      activeEditor = undefined;
    }

    function positionProgress(): void {
      if (!progressOverlay) return;
      const bounds = progressElement?.isConnected && progressElement.getBoundingClientRect();
      progressOverlay.hidden = !(bounds && bounds.width && bounds.height);
      if (!bounds || progressOverlay.hidden) return;
      progressOverlay.style.left = bounds.left + 'px';
      progressOverlay.style.top = bounds.top + 'px';
      progressOverlay.style.width = bounds.width + 'px';
      progressOverlay.style.height = bounds.height + 'px';
    }

    function showProgress(selector?: unknown, status?: unknown): void {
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
          (progressOverlay.firstElementChild as HTMLElement).textContent = String(status);
          progressBounds.observe(element);
        }
      }
      positionProgress();
    }

    function previewEffects(element: HTMLElement, patch: HtmlAreaPatch | null | undefined, applied: HtmlAreaPatch | null | undefined): unknown[] {
      const nodes = new Map<Element, Set<string>>([[element, new Set()]]);
      function measureStyleNames(node: Element, styles: object) {
        const names = nodes.get(node) ?? new Set<string>();
        for (const name of Object.keys(styles)) names.add(name);
        nodes.set(node, names);
      }
      for (const value of [patch, applied]) {
        measureStyleNames(element, value?.styles ?? {});
        for (const [key, change] of Object.entries(value?.nearby ?? {})) {
          const node = editorDeps.resolveNearbyArea(element, source, key);
          if (node) measureStyleNames(node, change.styles);
        }
        for (const group of value?.repeated ?? []) {
          for (const node of repeat.resolve(group.scope, element)?.values() ?? []) measureStyleNames(node, group.change.styles);
          const primary = group.primaryFallback && repeat.resolveOne(group.scope, group.primary, element);
          if (primary && group.primaryFallback) measureStyleNames(primary, group.primaryFallback.styles);
        }
      }
      return Array.from(nodes, ([node, styleNames]) => {
        if (!node.getClientRects().length) return null;
        const computed = getComputedStyle(node);
        if (computed.visibility === 'hidden') return null;
        const box = node.getBoundingClientRect();
        return [box.x, box.y, box.width, box.height,
          ...Array.from(styleNames, name => computed.getPropertyValue(name)),
          areaTextNode(node)?.data, node.getAttribute('data-policy-canvas-draft-interaction'),
          source.children(node).map(child => source.sourceChildren(node).indexOf(child))];
      });
    }

    function draftElement(draft: PickerDraft | undefined): HTMLElement | undefined {
      const matches = typeof draft?.selector === 'string' ? source.find(draft.selector) : [];
      if (!draft || matches.length !== 1) return;
      const node = matches[0] as HTMLElement;
      if (pausedTarget?.element === node && pausedDraft?.component === draft.component) return node;
      const { tagName, stableId, stableAttributes, textQuote } = draft.anchor ?? {};
      if ((tagName && node.localName !== tagName) || !node.getClientRects().length) return;
      if (Object.entries(stableAttributes ?? {}).some(([name, value]) => node.getAttribute(name) !== value)) return;
      const quoted: unknown = textQuote;
      const expectedText = typeof quoted === 'string' ? quoted : (quoted as { exact?: string } | null | undefined)?.exact;
      if (stableId) return node.id === stableId ? node : undefined;
      const knownQuotes = [expectedText, ...(draft.textQuotes ?? [])].filter(Boolean);
      const applied = draft.component === undefined ? undefined : appliedTargets.get(draft.component);
      if (!knownQuotes.length || knownQuotes.includes(quote(node.innerText ?? node.textContent)) ||
          (applied?.element === node && knownQuotes.includes(applied.baselineQuote))) return node;
    }

    function openDraftView(draft: PickerDraft | undefined): void {
      if (!draft || draftElement(draft)) return;
      restoringAreaView = true;
      try {
        if (draft.view) restoreAreaView(draft.view, source);
        else recoverLegacyAreaView(draft, source, draftElement);
      } finally {
        restoringAreaView = false;
      }
    }

    function clearPausedDraft(keepPreview: boolean): void {
      if (pausedTarget) {
        pausedTarget.resetInteraction();
        pausedTarget.element.removeAttribute('data-policy-canvas-draft-area');
        if (!keepPreview && pausedTarget.element.isConnected) pausedTarget.apply(pausedDraft?.applied);
      }
      pausedTarget = pausedDraft = pausedVisible = undefined;
    }

    function restorePausedDraft(repaint = false): void {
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
        notify({ type: 'policy-canvas:area-draft-visible', visible });
      }
    }

    function pauseDraft(draft: PickerDraft | undefined, target: Editor | undefined, restoreView = false): void {
      if (!draft || pausedDraft?.component !== draft.component) clearPausedDraft(false);
      pausedDraft = draft;
      if (target && target.component === draft?.component) pausedTarget = target;
      if (restoreView) {
        openDraftView(draft);
        // A newly mounted Canvas frame may not have layout until the next paint.
        requestAnimationFrame(() => {
          if (draft !== pausedDraft) return;
          restorePausedDraft();
          const element = pausedTarget?.element;
          const bounds = element?.getBoundingClientRect();
          if (element && bounds && (bounds.bottom > innerHeight || bounds.top < 0 || bounds.right > innerWidth || bounds.left < 0)) {
            element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          }
        });
      }
      restorePausedDraft(true);
    }

    // The registered prototype can render these nodes later when the user switches tabs.
    function restoreAppliedEdits(): void {
      for (const edit of appliedEdits.values()) {
        const prior = appliedTargets.get(edit.component);
        if (prior?.element.isConnected) {
          if (edit.patch.repeated && prior !== activeEditor && prior !== pausedTarget) prior.apply(edit.patch);
          continue;
        }
        prior?.sheet.ownerNode?.remove();
        appliedTargets.delete(edit.component);
        const matches = source.find(edit.selector);
        if (matches.length !== 1) continue;
        const element = matches[0] as HTMLElement;
        const editor = editorFor(element, edit);
        editor.baselineQuote = quote(element.innerText ?? element.textContent);
        editor.apply(edit.patch);
        appliedTargets.set(edit.component, editor);
      }
    }

    addEventListener('DOMContentLoaded', () => {
      function refreshEdits(): void {
        restoreAppliedEdits();
        restorePausedDraft(Boolean(pausedDraft?.patch?.repeated ?? pausedDraft?.applied?.repeated));
        if (activeEditor?.patch?.repeated && activeEditor.element.isConnected) activeEditor.apply(activeEditor.patch);
      }
      const observer = new MutationObserver(refreshEdits);
      observer.observe(document.body, { subtree: true, childList: true });
      requestAnimationFrame(refreshEdits);
    }, { once: true });

    function openLiveEdit(data: { selector: unknown; component: unknown; resume?: PickerDraft }, restore = true): void {
      cancelResume?.();
      const { selector, component, resume } = data;
      if (restore && resume) openDraftView(resume);
      const matches = typeof selector === 'string' ? source.find(selector) : [];
      const target = resume ? draftElement(resume) : picked;
      if (typeof selector !== 'string' || typeof component !== 'string' || !/^[a-z][a-z0-9_-]*$/.test(component) ||
          !target?.isConnected || matches.length !== 1 || matches[0] !== target) {
        if (restore && resume?.view?.length) {
          const finish = (): void => openLiveEdit(data, false);
          const observer = new MutationObserver(() => { if (draftElement(resume)) finish(); });
          observer.observe(document.body, { childList: true, subtree: true });
          const timer = setTimeout(finish, 1500);
          cancelResume = () => {
            clearTimeout(timer);
            observer.disconnect();
            cancelResume = undefined;
          };
        } else notify({ type: 'policy-canvas:edit-unavailable' });
        return;
      }
      deactivate();
      clearPausedDraft(pausedDraft?.component === component);
      activeEditor = editorFor(target, { component });
      activeEditor.selector = selector;
      activeEditor.component = component;
      picked = target;
      if (resume) {
        target.setAttribute('data-policy-canvas-area', '');
        const bounds = target.getBoundingClientRect();
        point = { x: (bounds.left + bounds.width / 2) / innerWidth, y: (bounds.top + bounds.height / 2) / innerHeight };
      }
      setInspect(true);
      notify({ type: 'policy-canvas:edit-selected', component, ...(resume && { area: areaDetails(target, selector) as AreaMessage }) });
    }

    addEventListener('message', event => {
      if (event.source !== parent || event.origin !== origin) return;
      const data = commandOf(event.data);
      if (data?.type === 'policy-canvas:area-progress') showProgress(data.selector, data.status);
      if (data?.type === 'policy-canvas:area-draft' && !activeEditor) {
        pauseDraft(data.draft as PickerDraft | undefined, undefined, data.restoreView === true);
      }
      if (data?.type === 'policy-canvas:live-edit-open') {
        openLiveEdit({ selector: data.selector, component: data.component, resume: data.resume as PickerDraft | undefined });
      }
      if (data?.type === 'policy-canvas:live-edit-close') {
        cancelResume?.();
        const previous = activeEditor;
        deactivate();
        if (data.draft) pauseDraft(data.draft as PickerDraft, previous);
        else if (Object.hasOwn(data, 'applied')) previous?.apply(data.applied as HtmlAreaPatch | null | undefined);
        showProgress();
        clear();
        setInspect(data.inspect === true);
      }
      if (data?.type === 'policy-canvas:edit-patch' && activeEditor) {
        const editor = activeEditor;
        const { component, apply, element } = editor;
        if (component === undefined || editor.selector === undefined) return;
        const patch = data.patch as HtmlAreaPatch | null | undefined;
        const applied = data.applied as HtmlAreaPatch | null | undefined;
        const verify = typeof data.verify === 'number' && data.verify ? data.verify : undefined;
        if (!element.isConnected) {
          if (verify) notify({ type: 'policy-canvas:preview-result', component, check: verify, changed: false });
          return;
        }
        if (typeof data.measurement === 'number') {
          notify({ type: 'policy-canvas:edit-metrics', component, measurement: data.measurement,
            metrics: { ...areaMetrics(element, areaTextNode), ...areaContext(element) } });
          return;
        }
        editor.controls?.(editor.patch, false, false);
        if (verify) {
          const measure = (): string => JSON.stringify(previewEffects(element, patch, applied));
          const previousPreview = data.comparePrevious ? measure() : undefined;
          apply(applied);
          const before = measure();
          apply(patch);
          const after = measure();
          notify({ type: 'policy-canvas:preview-result', component, check: verify, changed: before !== after,
            changedSinceRequest: previousPreview === undefined ? undefined : previousPreview !== after });
        } else apply(patch);
        editor.patch = patch;
        if (applied) {
          appliedEdits.set(component, { component, selector: editor.selector, patch: applied });
          appliedTargets.set(component, editor);
        } else {
          appliedEdits.delete(component);
          appliedTargets.delete(component);
        }
        const resizable = data.resizable === true;
        const reorderable = (editor.controls || resizable || data.reorderable)
          ? getControls(editor, component)(patch, resizable, data.reorderable === true)
          : false;
        const metrics: AreaMetrics & { neighborhood: object; colorTokens: object; reorderable: boolean } = {
          ...areaMetrics(element, areaTextNode), ...areaContext(element),
          colorTokens: areaColorTokens(element), reorderable,
        };
        notify({ type: 'policy-canvas:edit-metrics', component, metrics });
      }
    });
  }

  if (inspect) addEventListener('DOMContentLoaded', () => {
    if (activeSelector) {
      picked = source.find(activeSelector)[0] as HTMLElement | undefined;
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
  if (!live) addEventListener('click', event => { if (!selecting) pickViewButton(event); });
  addEventListener('message', event => {
    if (event.source !== parent || event.origin !== origin) return;
    const data = commandOf(event.data);
    if (data?.type === 'policy-canvas:area-clear') clear();
    if (live && data?.type === 'policy-canvas:inspect-mode') setInspect(data.active === true);
    if (data?.type === 'policy-canvas:area-parent' && picked?.parentElement) {
      const element = picked.parentElement;
      const cssPath = elementPath(element);
      if (cssPath) select(element, cssPath, point);
    }
    if (selecting && data?.type === 'policy-canvas:review-import') {
      const { anchor } = data;
      const reviewImportId = typeof data.reviewImportId === 'number' ? data.reviewImportId : undefined;
      const element = resolveReviewAnchor(anchor);
      const cssPath = element && elementPath(element);
      if (!element || !cssPath) {
        notify({ type: 'policy-canvas:review-import-miss', reviewImportId });
        return;
      }
      element.scrollIntoView({ block: 'center', inline: 'nearest' });
      const box = element.getBoundingClientRect();
      const position = { x: Math.min(1, Math.max(0, (box.left + box.width / 2) / innerWidth)),
        y: Math.min(1, Math.max(0, (box.top + box.height / 2) / innerHeight)) };
      select(element, cssPath, position, reviewImportId);
    }
  });
}
