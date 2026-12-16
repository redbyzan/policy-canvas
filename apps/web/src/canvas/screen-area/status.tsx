import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { createStore } from '../view-store.ts';

export type ScreenAreaAction = 'apply' | 'compare' | 'discard' | 'reset' | 'view-html' | 'reopen';
export type ScreenAreaButton = { hidden: boolean; disabled: boolean; label?: string };
export type ScreenAreaStatusView = {
  visible: boolean;
  status: string;
  design: string;
  designHidden: boolean;
  buttons: Record<ScreenAreaAction, ScreenAreaButton>;
};

const button = (): ScreenAreaButton => ({ hidden: true, disabled: false });
const initial: ScreenAreaStatusView = {
  visible: false, status: '', design: '', designHidden: false,
  buttons: { apply: button(), compare: button(), 'view-html': button(), reopen: button(), discard: button(), reset: button() },
};
const defaults: Record<ScreenAreaAction, { id: string; label: string; className: string }> = {
  apply: { id: 'screen-edit-apply', label: '시안 확정', className: 'primary' },
  compare: { id: 'screen-edit-compare', label: '원본 보기', className: 'tool' },
  'view-html': { id: 'screen-edit-view-html', label: 'HTML에서 시안 보기', className: 'secondary' },
  reopen: { id: 'reopen-draft-area', label: '시안 영역 다시 열기', className: 'tool' },
  discard: { id: 'screen-edit-discard', label: '시안 버리기', className: 'tool' },
  reset: { id: 'screen-edit-reset', label: '원본 복원', className: 'tool' },
};
const order: ScreenAreaAction[] = ['apply', 'compare', 'view-html', 'reopen', 'discard', 'reset'];

/** Presentation of the screen-edit status line and its actions; commands stay with the caller. */
export function mountScreenAreaStatus(host: HTMLElement, act: (action: ScreenAreaAction) => void) {
  const store = createStore(initial);

  function Status() {
    const view = useSyncExternalStore(store.subscribe, store.get);
    return <>
      <p id="screen-edit-status" className="screen-notes" role="status">{view.status}</p>
      <div className="screen-edit-actions">
        {order.map(action => {
          const { id, label, className } = defaults[action];
          const state = view.buttons[action];
          return <button key={action} type="button" id={id} className={className} hidden={state.hidden}
            disabled={state.disabled} onClick={() => act(action)}>{state.label ?? label}</button>;
        })}
      </div>
      <small id="screen-edit-design" className="screen-notes" hidden={view.designHidden}>{view.design}</small>
    </>;
  }

  flushSync(() => createRoot(host).render(<Status />));
  return {
    render(patch: Partial<Omit<ScreenAreaStatusView, 'buttons'>> & { buttons?: Partial<Record<ScreenAreaAction, Partial<ScreenAreaButton>>> }) {
      const { buttons, visible, ...rest } = patch;
      const next = { ...store.get().buttons };
      for (const action of Object.keys(buttons ?? {}) as ScreenAreaAction[]) next[action] = { ...next[action], ...buttons?.[action] };
      host.hidden = visible === undefined ? host.hidden : !visible;
      store.set({ ...rest, ...(buttons ? { buttons: next } : {}) });
    },
  };
}
