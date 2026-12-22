import type { HtmlAreaChange, HtmlAreaPatch } from '../composer-edit.mjs';
import type { AreaViewControl, FrameAnchor, FrameDraft } from '../frame-messages.mjs';
import type { AreaDragHandlers, AreaDragSource } from './frame-drag.mjs';
import type { installInlineEdit } from './frame-inline-edit.mjs';
import type { areaRepeatTools } from './frame-repeat-area.mjs';
import type { AreaResizePatch } from './frame-resize.mjs';

// Types only. Nothing in this module may be referenced from serialized iframe code.

export interface AreaSourceApi extends AreaDragSource {
  find(selector: string): Element[];
  apply(node: Element, order?: number[]): void;
  children(node: Element): Element[];
  sourceChildren(node: Element | null): Element[];
  consumeDragClick(event: Event): boolean;
}

export type AreaTextNode = (element: Element) => Text | undefined;
export type ResolveNearbyArea = (element: Element, source: AreaSourceApi, key: string) => Element | null | undefined;
export type InstallInlineEdit = typeof installInlineEdit;

export interface AreaMetrics {
  computed: Record<string, string>;
  directText: string | undefined;
  childCount: number;
  parentDisplay: string;
  size: { width: number; height: number };
}

export interface AreaOrderHandle {
  cancel(): void;
  update(enabled: boolean): boolean;
  itemAt(target: EventTarget | null): unknown;
}
export interface AreaGeometryHandle {
  cancel(): void;
  update(patch: AreaResizePatch | undefined, resizable: boolean): void;
}
export type BindDrag = <State extends object>(target: Element, source: AreaDragSource, handlers: AreaDragHandlers<State>) => () => void;

export interface AreaPatcherOptions {
  element: HTMLElement;
  source: AreaSourceApi;
  component: string;
  canTryInteraction: () => boolean;
}
export interface AreaPatcherDeps {
  areaTextNode: AreaTextNode;
  resolveNearbyArea: ResolveNearbyArea;
  areaRepeatTools: typeof areaRepeatTools;
  installInlineEdit: InstallInlineEdit;
}
export interface AreaPatcher {
  apply(patch: HtmlAreaPatch | null | undefined): void;
  sheet: CSSStyleSheet;
  resetInteraction(): void;
}
export type CreateAreaPatcher = (options: AreaPatcherOptions, deps: AreaPatcherDeps) => AreaPatcher;

export interface ReviewBridgeApi {
  quote(text: string | null | undefined): string | undefined;
  describeReviewElement(element: Element, cssPath: string, label: string | undefined): { anchor: FrameAnchor; section: object };
  resolveReviewAnchor(anchor: unknown): Element | undefined;
}
export interface AreaViewApi {
  captureAreaView(element: Element, elementPath: (element: Element) => string | undefined): AreaViewControl[];
  restoreAreaView(view: AreaViewControl[], source: AreaSourceApi): void;
  recoverLegacyAreaView(draft: FrameDraft, source: AreaSourceApi, draftElement: (draft: FrameDraft) => Element | undefined): void;
}

export interface PickerRule { selector: string; label: string }
export interface LiveEdit { selector: string; component: string; patch: HtmlAreaPatch }
export interface PickerConfig {
  rules: PickerRule[];
  inspect: boolean;
  activeSelector: string | null;
  liveEdits: LiveEdit[] | null;
}
export interface AreaSelectionDeps {
  areaTextNode: AreaTextNode;
  areaSource: () => AreaSourceApi;
  areaMetrics: (element: Element, areaTextNode: AreaTextNode) => AreaMetrics;
  areaNeighborhood: (element: Element, source: AreaSourceApi, areaTextNode: AreaTextNode) => object;
  areaColorTokens: (element: Element) => object;
  resolveNearbyArea: ResolveNearbyArea;
  areaRepeatTools: typeof areaRepeatTools;
}
interface EditorDeps extends Omit<AreaPatcherDeps, 'areaTextNode'> {
  createAreaPatcher: CreateAreaPatcher;
  installAreaOrder: (element: Element, source: AreaSourceApi, bindDrag: BindDrag, finish: (childOrder: number[]) => void) => AreaOrderHandle;
  installAreaResize: (element: HTMLElement, source: AreaSourceApi, bindDrag: BindDrag, canMove: (target: EventTarget | null) => boolean,
    apply: (patch: AreaResizePatch | undefined) => void, finish: (kind: 'move' | 'resize', values: Record<string, unknown>) => void,
    translateParts: (translate: string) => string[]) => AreaGeometryHandle;
  bindAreaDrag: BindDrag;
  translateParts: (translate: string) => string[];
}
export interface PickerDeps extends AreaSelectionDeps {
  reviewBridge: ReviewBridgeApi;
  editing?: EditorDeps & { areaView: AreaViewApi };
}

export interface HtmlAreaEditConfig {
  selector: string;
  component: string;
  patch?: HtmlAreaPatch;
  interactive: boolean;
  highlight: boolean;
}
export type HtmlAreaEditDeps = AreaSelectionDeps & EditorDeps;
export type { HtmlAreaChange };
