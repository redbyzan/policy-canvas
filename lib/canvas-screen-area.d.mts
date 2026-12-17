import type { HtmlAreaPatch } from './composer-edit.mjs';

export type ScreenAreaAction = 'apply' | 'compare' | 'discard' | 'reset' | 'view-html' | 'reopen';
export type ScreenAreaButton = { hidden: boolean; disabled: boolean; label?: string };
export type ScreenAreaStatusView = {
  visible: boolean;
  status: string;
  design: string;
  designHidden: boolean;
  buttons: Record<ScreenAreaAction, ScreenAreaButton>;
};
export type ScreenAreaStatusPatch = Partial<Omit<ScreenAreaStatusView, 'buttons'>> & {
  buttons?: Partial<Record<ScreenAreaAction, Partial<ScreenAreaButton>>>;
};

/** Presentation of the screen-edit status line and its actions; commands stay with the caller. */
export declare function mountScreenAreaStatus(host: HTMLElement, act: (action: ScreenAreaAction) => void): {
  render: (patch: ScreenAreaStatusPatch) => void;
};

export type AreaSelectionView = {
  label: string;
  property: string;
  canEdit: boolean;
  canDirectEdit: boolean;
  canSelectParent: boolean;
  locked: boolean;
  canSend: boolean;
  ready: boolean;
  attachedLabel?: string;
  clearAttached: boolean;
  progress: string;
};
export type AreaSelectionActions = {
  submit: (question: boolean) => void;
  updateDraft: () => void;
  close: () => void;
  edit: () => void;
  selectParent: () => void;
  detach: () => void;
  selectModel: () => void;
};
/** The selection composer starts hidden; `form` and `message` are the elements the mount rendered. */
export declare function mountAreaSelection(
  hosts: { composer: HTMLElement; progress: HTMLElement; attached: HTMLElement },
  actions: AreaSelectionActions,
): {
  set: (patch: Partial<AreaSelectionView>) => void;
  form: HTMLFormElement;
  message: HTMLTextAreaElement;
  canSend: () => boolean;
};

export type AreaToolbarView = {
  visible: boolean;
  manual: boolean;
  hasParent: boolean;
  parentDisabled: boolean;
  undoDisabled: boolean;
  redoDisabled: boolean;
};
export type AreaToolbarActions = {
  setMode: (mode: 'manual' | 'ai') => void;
  selectParent: () => void;
  history: (action: 'undo' | 'redo') => void;
};
export declare function mountAreaToolbar(
  hosts: { modes: HTMLElement; history: HTMLElement },
  actions: AreaToolbarActions,
): {
  set: (patch: Partial<AreaToolbarView>) => void;
  focusManual: () => void;
};

export type ManualAreaValueId =
  | 'text' | 'font-size' | 'font-weight' | 'text-align'
  | 'width' | 'height' | 'width-px' | 'height-px'
  | 'move-x' | 'move-y' | 'align-self' | 'left' | 'top'
  | 'background' | 'foreground' | 'border-radius'
  | 'padding-inline' | 'padding-block' | 'padding-top' | 'padding-bottom' | 'padding-left' | 'padding-right'
  | 'border-style' | 'border-width' | 'border-color'
  | 'gap' | 'align' | 'distribution';
export type ManualAreaHiddenId =
  | 'text-field' | 'resize-hint' | 'position' | 'pinned-position' | 'align-self-field'
  | 'layout' | 'enable' | 'layout-fields' | 'direction' | 'wrap-field' | 'reorder-hint';
export type ManualAreaColorName = 'background' | 'foreground' | 'border-color';
export type ManualAreaValue = string | number;
export type ManualAreaColorTokens = { selected: string; options: string[] };
export type ManualAreaView = {
  visible: boolean;
  locked: boolean;
  values: Record<ManualAreaValueId, ManualAreaValue>;
  hidden: Record<ManualAreaHiddenId, boolean>;
  wrap: boolean;
  direction: string | undefined;
  alignLabel: string;
  distributionLabel: string;
  gaps: number[];
  colors: Record<ManualAreaColorName, ManualAreaColorTokens>;
  placeholders: { x: string; y: string };
  autoOptionHidden: { width: boolean; height: boolean };
};
export type ManualAreaPatch = Partial<Omit<ManualAreaView, 'values' | 'hidden' | 'colors' | 'autoOptionHidden' | 'placeholders'>> & {
  values?: Partial<ManualAreaView['values']>;
  hidden?: Partial<ManualAreaView['hidden']>;
  colors?: Partial<ManualAreaView['colors']>;
  autoOptionHidden?: Partial<ManualAreaView['autoOptionHidden']>;
  placeholders?: Partial<ManualAreaView['placeholders']>;
};
/** Measurements the board reports for the selected element. */
export type AreaMetrics = {
  computed?: Record<string, string>;
  size?: Partial<Record<'width' | 'height', number>>;
  childCount?: number;
  directText?: string;
  parentDisplay?: string;
  colorTokens?: Record<string, string>;
  reorderable?: boolean;
};
export type ManualAreaContext = AreaMetrics & { editableText?: boolean; tokens?: Record<string, string> };

export declare function mountManualAreaFields(host: HTMLElement): { render: (patch: ManualAreaPatch) => void };
export declare function manualAreaView(input: {
  context: ManualAreaContext;
  metrics?: AreaMetrics;
  patch?: HtmlAreaPatch;
  spacing: Record<string, number>;
  locked: boolean;
  resizable: boolean;
}): ManualAreaPatch;
