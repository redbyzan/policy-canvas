import type { HtmlAreaPatch } from './composer-edit.mjs';
import type { InputClass, WorkflowStateId } from './workflow-machine.mjs';

export type FramePoint = { x: number; y: number };
export type AreaViewControl = { kind: 'tab'; selector: string; label: string } | { kind: 'details'; selector: string };
export type FrameAnchor = {
  cssPath: string; tagName?: string | null; stableId?: string | null; textQuote?: string | null | { exact?: string };
  stableAttributes?: Record<string, string>; strictPath?: boolean;
};
export type FrameArea = {
  anchor: FrameAnchor;
  section: object;
  label?: string;
  htmlContext?: object;
  view?: AreaViewControl[];
};
export type FrameDraft = {
  selector?: string; component?: string; conversation?: string;
  patch?: HtmlAreaPatch | null; applied?: HtmlAreaPatch | null; view?: AreaViewControl[];
  anchor?: FrameAnchor; textQuotes?: string[];
};

export type ScreenFrameMessage =
  | ({ type: 'policy-canvas:area'; reviewImportId?: number; point?: FramePoint; region?: { top: number; bottom: number } } & FrameArea)
  | { type: 'policy-canvas:review-import-miss'; reviewImportId?: number }
  | { type: 'policy-canvas:zoom-wheel'; deltaY: number; x: number; y: number }
  | { type: 'policy-canvas:touch-pan'; dx: number; dy: number }
  | { type: 'policy-canvas:pass'; token: string }
  | { type: 'policy-canvas:pm-step'; step: 'ready' | 'unavailable' | 'sent' | 'answered' | 'missing' }
  | { type: 'policy-canvas:pm-compared'; version: 'before' | 'after' }
  | { type: 'policy-canvas:edit-ready'; component?: string }
  | { type: 'policy-canvas:edit-unavailable' }
  | { type: 'policy-canvas:edit-selected'; component: string; area?: FrameArea }
  | { type: 'policy-canvas:edit-resize'; component: string; width?: number; height?: number }
  | { type: 'policy-canvas:edit-move'; component: string; translate: string }
  | { type: 'policy-canvas:edit-order'; component: string; childOrder: number[] }
  | { type: 'policy-canvas:area-draft-visible'; visible: boolean }
  | { type: 'policy-canvas:preview-result'; component: string; check: number; changed: boolean; changedSinceRequest?: boolean }
  | { type: 'policy-canvas:edit-metrics'; component: string; metrics: object; measurement?: number };

export type FrameCommand =
  | { type: 'policy-canvas:area-clear' }
  | { type: 'policy-canvas:area-parent' }
  | { type: 'policy-canvas:inspect-mode'; active: boolean }
  | { type: 'policy-canvas:review-import'; anchor?: FrameAnchor; reviewImportId?: number }
  | { type: 'policy-canvas:area-progress'; selector?: string; status?: string }
  | { type: 'policy-canvas:area-draft'; draft?: FrameDraft; restoreView?: boolean }
  | { type: 'policy-canvas:live-edit-open'; selector: string; component?: string; resume?: FrameDraft }
  | { type: 'policy-canvas:live-edit-close'; draft?: FrameDraft; applied?: HtmlAreaPatch | null; inspect?: boolean }
  | { type: 'policy-canvas:edit-spacing'; spacing?: string | null }
  | { type: 'policy-canvas:edit-patch'; patch?: HtmlAreaPatch | null; applied?: HtmlAreaPatch | null; resizable?: boolean;
      reorderable?: boolean; measurement?: number; verify?: number; comparePrevious?: boolean };

// Receiving a packet does not establish its payload types. Retain the discriminator
// and the relevant keys while leaving the values untrusted for the receiver's checks.
export type MessagePayloadOnWire<Message extends { type: string }> = Message extends { type: infer Type }
  ? { type: Type } & { [Key in Exclude<keyof Message, 'type'>]?: unknown } : never;

export type WorkflowVerifyCommand = { type: 'policy-canvas:verify-prototype'; runId: string; channel?: string };
export type WorkflowObservation = { id: string; error: boolean; complete: boolean };
export type WorkflowFrameMessage =
  | { type: 'policy-canvas:prototype-verification'; runId: string; channel?: string | null; observations: WorkflowObservation[] }
  | { type: 'policy-canvas:workflow-state'; channel: string; seq: number; inputClass: InputClass; from: WorkflowStateId; to: WorkflowStateId };
