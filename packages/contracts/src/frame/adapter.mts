import { areaTranslateParts } from '../composer-edit.mjs';
import type { DesignEditRule, HtmlAreaPatch } from '../composer-edit.mjs';
import { areaViewSource } from './frame-area-view.mjs';
import { areaNeighborhood, resolveNearbyArea } from './frame-area-neighborhood.mjs';
import { areaSource, installAreaOrder } from './frame-area-order.mjs';
import { installFrameCanvasPan } from './frame-canvas-pan.mjs';
import { areaColorTokens } from './frame-color-tokens.mjs';
import { bindAreaDrag } from './frame-drag.mjs';
import { installInlineEdit } from './frame-inline-edit.mjs';
import { installAreaResize } from './frame-resize.mjs';
import { reviewBridgeSelectionSource } from './review-bridge-selection.mjs';
import { areaMetrics, areaTextNode } from './frame-area-runtime.mjs';
import {
  installCanvasZoomBridge, installIsolatedStorage, runAppliedAreaEdit, runComposerEdit, runFrameScript, runHtmlAreaEdit, runPmReview,
} from './frame-edit-runtime.mjs';
import type { ComposerEditConfig, FrameScriptConfig } from './frame-edit-runtime.mjs';
import { areaRepeatTools } from './frame-repeat-area.mjs';
import { createAreaPatcher } from './frame-patch-runtime.mjs';
import { runHtmlSectionPicker } from './frame-picker-runtime.mjs';
import type { HtmlAreaEditConfig, LiveEdit, PickerConfig } from './frame-runtime-types.mjs';

// The runtime is typed TypeScript. The iframe receives the emitted JavaScript of each function,
// invoked with its dependencies passed explicitly; no template text is executed in this process.
type Serializable = (...args: never[]) => unknown;

const json = (value: unknown): string => (JSON.stringify(value) ?? 'null').replaceAll('<', '\\u003c');
const source = (fn: Serializable): string => fn.toString();
const call = (fn: Serializable, ...args: string[]): string => `(${source(fn)})(${args.join(', ')})`;
const script = (body: string): string => `<script>(() => {\n${body};\n})();</script>`;
const dependencies = (entries: Record<string, string>): string =>
  `{ ${Object.entries(entries).map(([name, value]) => `${name}: ${value}`).join(',\n') } }`;

const reviewBridge = `(() => {\n${reviewBridgeSelectionSource}\nreturn { quote, describeReviewElement, resolveReviewAnchor };\n})()`;
const areaView = `(() => {\n${areaViewSource}\nreturn { captureAreaView, restoreAreaView, recoverLegacyAreaView };\n})()`;

function selectionDependencies(): Record<string, string> {
  return {
    areaTextNode: source(areaTextNode),
    areaMetrics: source(areaMetrics),
    areaNeighborhood: source(areaNeighborhood),
    areaColorTokens: source(areaColorTokens),
    areaSource: source(areaSource),
    resolveNearbyArea: source(resolveNearbyArea),
    areaRepeatTools: source(areaRepeatTools),
  };
}

function editorDependencies(): Record<string, string> {
  return {
    resolveNearbyArea: source(resolveNearbyArea),
    areaRepeatTools: source(areaRepeatTools),
    installInlineEdit: source(installInlineEdit),
    createAreaPatcher: source(createAreaPatcher),
    installAreaOrder: source(installAreaOrder),
    installAreaResize: source(installAreaResize),
    bindAreaDrag: source(bindAreaDrag),
    translateParts: source(areaTranslateParts),
  };
}

export const isolatedStorage = script(call(installIsolatedStorage));

export const canvasZoomBridge = script(call(installCanvasZoomBridge, source(installFrameCanvasPan)));

export function frameScript(config: FrameScriptConfig): string {
  return script(call(runFrameScript, json(config)));
}

export function htmlSectionPicker(rules: DesignEditRule[], inspect = false, activeSelector?: string, liveEdits?: LiveEdit[]): string {
  const config: PickerConfig = {
    rules: rules.map(({ selector, label }) => ({ selector: selector as string, label })),
    inspect,
    activeSelector: activeSelector ?? null,
    liveEdits: liveEdits ?? null,
  };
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
    @media(prefers-reduced-motion:reduce){[data-policy-canvas-progress]::before{animation:none;background:none}}</style>` +
    script(call(runHtmlSectionPicker, json(config), dependencies({
      ...selectionDependencies(), reviewBridge,
      ...(liveEdits && { editing: dependencies({ ...editorDependencies(), areaView }) }),
    })));
}

export function htmlAreaEditFrame(rule: DesignEditRule, patch?: HtmlAreaPatch, interactive = false, highlight = false): string {
  const config: HtmlAreaEditConfig = { selector: rule.selector as string, component: rule.component, patch, interactive, highlight };
  if (!interactive && !patch?.nearby && !patch?.interaction && !patch?.repeated) {
    return script(call(runAppliedAreaEdit, json(config), source(areaSource), source(areaTextNode)));
  }
  return script(call(runHtmlAreaEdit, json(config), dependencies({ ...selectionDependencies(), ...editorDependencies() })));
}

export function composerEditFrame(rule: DesignEditRule, viewSpacing?: string, comparison = false, preselected = false,
  { passive = false }: { passive?: boolean } = {}): string {
  const options: ComposerEditConfig = { config: rule, viewSpacing: viewSpacing ?? null, comparison, preselected, passive };
  return `<style>
    [data-policy-canvas-select], [data-policy-canvas-area] { outline: 2px solid var(--pc-region-accent, #7188a5); outline-offset: 3px; }
    [data-policy-canvas-select] { cursor: pointer; }
    [data-policy-canvas-compare] { outline: 1px solid var(--pc-region-accent); outline-offset: 2px; }
  </style>` + script(call(runComposerEdit, json(options)));
}

export function pmReviewFrame(withoutReply: boolean): string {
  return `<style>#policy-demo-next,#policy-demo-complete,#policy-demo-guide-open { display: none !important; }</style>` +
    script(call(runPmReview, json(Boolean(withoutReply))));
}
