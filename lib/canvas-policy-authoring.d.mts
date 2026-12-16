export type PolicyFieldName = 'title' | 'scenario' | 'given' | 'when' | 'then';
export type PolicyInput = Partial<Record<PolicyFieldName, string>>;

export type PolicyDraftEditorMount = {
  setOpen: (open: boolean) => void;
  setBusy: (busy: boolean) => void;
  fill: (input?: PolicyInput) => void;
  focus: (name: PolicyFieldName) => void;
};
export type WorkflowPolicyEditorMount = {
  setOpen: (open: boolean) => void;
  setBusy: (busy: boolean) => void;
  setSource: (source: string) => void;
  focus: () => void;
};

/** Mounts the draft form into #policy-editor-slot; methods are synchronous so callers may focus right after. */
export declare function mountPolicyDraftEditor(options: {
  slot: HTMLElement; onSubmit: (form: HTMLFormElement) => void; onCancel: () => void;
}): PolicyDraftEditorMount;
/** Mounts the direct-edit form into #workflow-policy-editor-slot; `source` is passed to onSubmit unmodified. */
export declare function mountWorkflowPolicyEditor(options: {
  slot: HTMLElement; onSubmit: (source: string) => void; onCancel: () => void;
}): WorkflowPolicyEditorMount;
