import { useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { createStore, type Store } from '../view-store.ts';
import type { WorkflowPolicyEditorMount } from '../../../../../lib/canvas-policy-authoring.mjs';

type WorkflowState = { open: boolean; busy: boolean; source: string };

function WorkflowEditor({ store, onSubmit, onCancel }: { store: Store<WorkflowState>; onSubmit: (source: string) => void; onCancel: () => void }) {
  const { open, busy, source } = useSyncExternalStore(store.subscribe, store.get);
  return (
    <form id="workflow-policy-editor" hidden={!open} onSubmit={event => { event.preventDefault(); onSubmit(source); }}>
      <label htmlFor="workflow-policy-input">정책 원문 직접 편집</label>
      <textarea id="workflow-policy-input" rows={8} required spellCheck={false} value={source}
        onChange={event => store.set({ source: event.target.value })} />
      <div className="workflow-actions">
        <button type="submit" id="save-workflow-policy" className="primary" disabled={busy}>원문 저장</button>
        <button type="button" id="cancel-workflow-policy" className="secondary" onClick={onCancel}>취소</button>
      </div>
    </form>
  );
}

/** Mounts the direct-edit form into #workflow-policy-editor-slot; `source` is passed to onSubmit unmodified. */
export function mountWorkflowPolicyEditor({ slot, onSubmit, onCancel }: {
  slot: HTMLElement; onSubmit: (source: string) => void; onCancel: () => void;
}): WorkflowPolicyEditorMount {
  const store = createStore<WorkflowState>({ open: false, busy: false, source: '' });
  const root = createRoot(slot);
  flushSync(() => root.render(<WorkflowEditor store={store} onSubmit={onSubmit} onCancel={onCancel} />));
  return {
    setOpen: (open: boolean) => store.set({ open }),
    setBusy: (busy: boolean) => store.set({ busy }),
    setSource: (source: string) => store.set({ source }),
    focus() { slot.querySelector<HTMLTextAreaElement>('#workflow-policy-input')?.focus(); },
  };
}
export type { WorkflowPolicyEditorMount } from '../../../../../lib/canvas-policy-authoring.mjs';
