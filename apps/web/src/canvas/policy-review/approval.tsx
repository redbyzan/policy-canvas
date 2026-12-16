import { createRoot } from 'react-dom/client';
import { useSyncExternalStore } from 'react';

import type { PolicyApprovalState, PolicyApprovalView } from '../../../../../lib/canvas-policy-review.mjs';
export type { PolicyApprovalState } from '../../../../../lib/canvas-policy-review.mjs';

/**
 * Inline "이 버전 승인" action. State comes from the composer; the click only calls `onApprove`,
 * which runs the existing inspection-guarded request. No approval or write logic lives here.
 */
export function mountPolicyApproval({ slot, onApprove }: { slot: HTMLElement; onApprove: () => void }): PolicyApprovalView {
  let state: PolicyApprovalState = { hidden: true, disabled: true };
  const listeners = new Set<() => void>();
  const subscribe = (l: () => void) => { listeners.add(l); return () => void listeners.delete(l); };
  function Approve() {
    const s = useSyncExternalStore(subscribe, () => state);
    return <button type="button" id="ai-approve" className="primary" aria-describedby="ai-approval-hint"
      hidden={s.hidden} disabled={s.disabled}
      onClick={() => { if (!state.disabled && !state.hidden) onApprove(); }}>이 버전 승인</button>;
  }
  createRoot(slot).render(<Approve />);
  return {
    set(next: PolicyApprovalState) {
      if (next.hidden === state.hidden && next.disabled === state.disabled) return;
      state = next;
      listeners.forEach(l => l());
    },
  };
}
export type PolicyApprovalMount = ReturnType<typeof mountPolicyApproval>;
