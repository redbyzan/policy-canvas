/** One policy the registration form may link to the new screen. */
export type RegistrationPolicy = { id: string; title: string };
export type RegistrationSection = { title: string; content: string };
export type ScreenRegistration = {
  title: string; summary: string; sections: RegistrationSection[]; policyDraftId?: string;
};
export type ScreenRegistrationView = {
  enabled: boolean;
  design: string;
  policies: readonly RegistrationPolicy[];
  selectedPolicy: string;
  aiAvailable: boolean;
  aiDisabled: boolean;
  busy: boolean;
  error: string;
  formVersion: number;
};
export type ScreenRegistrationMount = {
  /** Merges a patch into the view without remounting the form. */
  set: (patch: Partial<ScreenRegistrationView>) => void;
  /** Remounts the form (fresh fields), clearing error and busy. */
  reset: (patch: Partial<ScreenRegistrationView>) => void;
};

export type ChangeFinding = {
  kind: string; title: string; state?: string; scenario?: string; reason?: string; sourcePath?: string; screenId?: string;
};
export type ChangeScopeData = {
  inspected: number;
  scope: readonly string[];
  findings: readonly ChangeFinding[];
  references?: readonly { path: string }[];
};
/** Returns the policy-tab URL for a screen that exists on the canvas, otherwise undefined (no link rendered). */
export type PolicyHref = (screenId: string) => string | undefined;

/** Mounts the registration form into the dialog; methods are synchronous so callers may focus right after. */
export declare function mountScreenRegistration(dialog: HTMLDialogElement, actions: {
  close: () => void;
  createWithAi: () => void;
  save: (registration: ScreenRegistration) => void;
}, settingsHref: string): ScreenRegistrationMount;
/** Renders the change-scope summary into the container, reusing its React root. Exported to the canvas as renderReactChangeScope. */
export declare function renderChangeScope(container: HTMLElement, change: ChangeScopeData, policyHref: PolicyHref): void;
/** Renders the five uncontrolled fields into an existing container (e.g. fieldset#unlinked-policy-fields). */
export declare function mountPolicyFields(options: { container: HTMLElement; idPrefix?: string }): void;
