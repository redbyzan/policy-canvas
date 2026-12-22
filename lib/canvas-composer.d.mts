import type { ModelProvider } from './canvas-ai.mjs';

export type ComposerView = {
  placeholder: string;
  suggestion: string;
  hint: string;
  action: string;
  disabled: boolean;
  pending: boolean;
};
export type ComposerActions = {
  input: () => void;
  composition: (composing: boolean) => void;
  beforeInput: (event: InputEvent) => void;
  keyDown: (event: KeyboardEvent) => void;
  stop: () => void;
};

type Option = { id: string; label: string };
export type ModelPickerView = {
  models: readonly (Option & { provider?: ModelProvider })[];
  providers?: readonly { id: ModelProvider; label: string; status: string }[];
  model: string;
  label: string;
  effort: string;
  efforts: readonly Option[];
  defaultEffortLabel: string;
  status: string;
  refreshing: boolean;
};

export type ModelPickerActions = {
  refresh: () => void;
  select: (model: string) => void;
  effort: (effort: string) => void;
};
export declare function mountConversationComposer(input: HTMLElement, submit: HTMLElement, placeholder: string, actions: ComposerActions): {
  message: HTMLTextAreaElement;
  send: HTMLButtonElement;
  set: (state: Partial<ComposerView>) => void;
};
export declare function mountConversationModelPicker(trigger: HTMLElement, popover: HTMLElement, actions: ModelPickerActions): {
  set: (patch: Partial<ModelPickerView>) => void;
  get: () => ModelPickerView;
};
