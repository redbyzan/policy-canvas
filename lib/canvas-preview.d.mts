export type PrototypeScenario = { id: string; title: string };
export type WorkflowPrototypeView = { title: string; summary: string; disabled: boolean; chatHref: string };
export type PrototypeView = {
  /** Scenarios of the selected screen; the selection resets to the first one whenever this list is replaced. */
  scenarios: readonly PrototypeScenario[];
  scenarioId: string;
  policyTitle: string;
  running: boolean;
  runHidden: boolean;
  busy: boolean;
  available: boolean;
  workflow?: WorkflowPrototypeView;
  registered?: { label: string; status: string; detail: string };
  approved?: { status: string };
  handoff?: { record: string };
};
export type PrototypeActions = {
  selectScenario: (id: string) => void;
  run: () => void;
  closeRun: () => void;
  showPolicy: () => void;
  openRegistered: () => void;
  startReview: () => void;
  openWorkflow: () => void;
  openHandoff: (trigger: HTMLButtonElement) => void;
};

export type PmMode = 'send' | 'no-reply' | 'compare';
export type PmVersion = 'before' | 'after';
export type PmStep = 'loading' | 'ready' | 'sent' | 'answered' | 'missing' | 'unavailable';
export type ReviewView = {
  visible: boolean;
  buildVersion: string;
  policyVersion: string;
  spacing?: { before: number; after: number };
  session?: { mode: PmMode; step: PmStep; version: PmVersion };
};
export type ReviewActions = {
  launch: (mode: PmMode) => void;
  close: () => void;
  compare: (version: PmVersion) => void;
};

export type OverviewHosts = { design: HTMLElement; prototype: HTMLElement; policy: HTMLElement };
export type PreviewOverview = {
  choices: readonly { revision: string; label: string }[];
  revision: string;
  designStatus: string;
  designDescription: string;
  hasDesign: boolean;
  designOpen: boolean;
  showingPausedDraft: boolean;
  busy: boolean;
  available: boolean;
  prototypeSummary: string;
  registered: boolean;
};
export type OverviewActions = {
  selectDesign: (revision: string) => void;
  openDesign: (revision: string) => void;
  closeDesign: () => void;
  editDesign: (revision: string) => void;
  openPrototype: (focusRegistered: boolean) => void;
};

export declare function mountPrototypePanel(host: HTMLElement, actions: PrototypeActions): {
  set: (patch: Partial<PrototypeView>) => void;
  get: () => PrototypeView;
};

export declare function mountPmReview(host: HTMLElement, actions: ReviewActions): (patch: Partial<ReviewView>) => void;
export declare function mountPreviewOverview(hosts: OverviewHosts, actions: OverviewActions): (patch: Partial<PreviewOverview>) => void;
