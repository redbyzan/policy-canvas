export type WorkflowCaseDef = {
  id: string; label: string; inputs: readonly string[]; path: readonly string[];
  expected: { error?: boolean; complete?: boolean };
};
export type WorkflowEdgeDef = {
  id: string; from: string; to: string; cases: readonly string[]; kind: 'ok' | 'error'; d: string; label: string;
};
export type WorkflowMachineConfig = {
  cases: readonly WorkflowCaseDef[];
  edges: readonly WorkflowEdgeDef[];
  states: readonly { id: string; label: string }[];
  nodeBox: Readonly<Record<string, readonly [number, number]>>;
  inputLabels: Readonly<Record<string, string>>;
  caseText: (flags: unknown) => string;
};
export type WorkflowCaseResult = { passed: boolean; text: string };
export type WorkflowMachineView = {
  selected: string;
  /** Current state id highlighted only when the prototype reports live transitions. */
  actual: string;
  live: boolean;
  /** Edge id of the last observed transition, if live. */
  lastEdge?: string;
  results: Readonly<Record<string, WorkflowCaseResult | undefined>>;
  emptyResult: string;
  bindings: Readonly<Record<string, readonly string[]>>;
  actualStatus: string;
  bindingNote: string;
  /** Declared Gherkin policy source for the current prototype version. */
  policy?: { source: string; digest: string };
};
export type WorkflowMachineActions = { select: (id: string) => void };
export type WorkflowHistoryReport = {
  key: string;
  summary: string;
  version: string;
  cases: readonly { id: string; text: string }[];
};
export type WorkflowDialogView = {
  title: string;
  meta: string;
  status: string;
  loading: boolean;
  register: boolean;
  verify: boolean;
  disabled: boolean;
  resetDisabled: boolean;
};
export type WorkflowDialogActions = { reset: () => void; register: () => void; verify: () => void };

export declare function mountWorkflowMachine(
  host: HTMLElement, config: WorkflowMachineConfig, actions: WorkflowMachineActions,
): (view: Partial<WorkflowMachineView>) => void;
export declare function mountWorkflowHistory(host: HTMLElement): (reports: readonly WorkflowHistoryReport[]) => void;
export declare function mountWorkflowDialog(dialog: HTMLDialogElement, actions: WorkflowDialogActions): {
  set: (view: Partial<WorkflowDialogView>) => void;
  frame: HTMLIFrameElement;
  machine: HTMLElement;
  closeButton: HTMLButtonElement;
  verifyButton: HTMLButtonElement;
};
