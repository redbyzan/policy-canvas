import { useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { PolicyFields, emptyPolicyValues, policyValues, type PolicyFieldName, type PolicyInput, type PolicyValues } from './fields.tsx';
import { createStore, type Store } from '../view-store.ts';
import type { PolicyDraftEditorMount } from '../../../../../lib/canvas-policy-authoring.mjs';

type DraftState = { open: boolean; busy: boolean; values: PolicyValues };

function DraftEditor({ store, onSubmit, onCancel }: { store: Store<DraftState>; onSubmit: (form: HTMLFormElement) => void; onCancel: () => void }) {
  const { open, busy, values } = useSyncExternalStore(store.subscribe, store.get);
  return (
    <form id="policy-editor" className="policy-editor" hidden={!open}
      onSubmit={event => { event.preventDefault(); onSubmit(event.currentTarget); }}>
      <h2>정책 초안 작성</h2>
      <PolicyFields idPrefix="policy-editor-" values={values} onChange={(name, value) => store.set({ values: { ...store.get().values, [name]: value } })} />
      <div className="form-actions">
        <button id="cancel-policy-editor" className="secondary" type="button" onClick={onCancel}>닫기</button>
        <button id="save-policy-draft" className="primary" type="submit" disabled={busy}>정책 초안 저장</button>
      </div>
    </form>
  );
}

/** Mounts the draft form into #policy-editor-slot. Methods are synchronous so callers may focus right after. */
export function mountPolicyDraftEditor({ slot, onSubmit, onCancel }: {
  slot: HTMLElement; onSubmit: (form: HTMLFormElement) => void; onCancel: () => void;
}): PolicyDraftEditorMount {
  const store = createStore<DraftState>({ open: false, busy: false, values: emptyPolicyValues });
  const root = createRoot(slot);
  flushSync(() => root.render(<DraftEditor store={store} onSubmit={onSubmit} onCancel={onCancel} />));
  const form = () => slot.querySelector<HTMLFormElement>('#policy-editor');
  return {
    setOpen: (open: boolean) => store.set({ open }),
    setBusy: (busy: boolean) => store.set({ busy }),
    fill: (input?: PolicyInput) => store.set({ values: policyValues(input) }),
    focus(name: PolicyFieldName) { form()?.querySelector<HTMLTextAreaElement>(`[name="${name}"]`)?.focus(); },
  };
}
export type { PolicyDraftEditorMount } from '../../../../../lib/canvas-policy-authoring.mjs';
