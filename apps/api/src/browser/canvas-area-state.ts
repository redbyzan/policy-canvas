import type { AreaMetrics, ManualAreaContext } from '../../../../lib/canvas-screen-area.mjs';
import type { ScreenEditValue } from '../../../../lib/composer-edit.mjs';
import type { AreaViewControl, ScreenSelection } from '../../../../lib/screen-selection.mjs';
import type { FrameEditor } from './canvas-state.js';

/** What the controller edits: a patch, or the spacing token name for the older single-property editors. */
export type AreaValue = ScreenEditValue | null;
/** The measurements the board reports for the selected element; `computed` is always present once stored. */
export type HtmlContext = ManualAreaContext & {
  computed: Record<string, string>; editableText: boolean; tokens?: Record<string, string>; hasParent?: boolean;
};
export type EditMetrics = AreaMetrics & { computed: Record<string, string> };
/** A board-selected area; the board sends `htmlContext` only for HTML screens. */
export type AreaSelection = ScreenSelection & { frameId: string; htmlContext?: HtmlContext; view?: AreaViewControl[] };
export type AreaDraft = {
  selector: string | undefined; component: string; anchor: ScreenSelection['anchor']; view?: AreaViewControl[];
  textQuotes: string[]; applied: ScreenEditValue | null; patch: ScreenEditValue | null; conversation?: string;
};
type PreviewCheck = { id: number; patch: AreaValue; comparePrevious: boolean; changed?: boolean };
export type AreaMode = 'ai' | 'manual';
/** The open screen-edit session shared by the composer, preview and board controls. */
export type ScreenEditing = {
  editor: FrameEditor;
  selected: boolean;
  original: boolean;
  selection?: AreaSelection;
  areaMode: AreaMode;
  fromConversation: boolean;
  past: AreaValue[];
  future: AreaValue[];
  direct?: { patch: AreaValue };
  noNewVisiblePreview?: AreaValue;
  metrics?: EditMetrics;
  activeInput?: HTMLElement;
  verifiesPreview?: boolean;
  previewCheck?: PreviewCheck;
  verifiedPatch?: AreaValue;
  displayed?: AreaValue;
  resizable?: boolean;
  reorderable?: boolean;
  applied?: ScreenEditValue;
  newPreview?: AreaValue;
  unavailable?: boolean;
};
/** A saved session restored from the workspace only knows the editor, selection, mode and history stacks. */
type PausedEditing = Pick<ScreenEditing, 'editor' | 'areaMode' | 'past' | 'future'> & Partial<ScreenEditing>;
export type PausedEdit = { editing: PausedEditing; draft: AreaDraft };
