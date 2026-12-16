import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { createStore } from '../view-store.ts';

import type {
  DevelopmentDecision as Decision,
  DevelopmentApprovalView as ApprovalView,
  mountDevelopmentApprovalView as mountDevelopmentApprovalViewContract,
} from '../../../../../lib/canvas-development.mjs';

export function mountDevelopmentApprovalView(dialog: HTMLDialogElement, decide: (decision: Decision) => void): ReturnType<typeof mountDevelopmentApprovalViewContract> {
  const store = createStore<ApprovalView>({
    inbox: '', status: '', title: '', target: '', awaiting: false, busy: false,
  });
  let link: HTMLAnchorElement | null = null;

  function Approval() {
    const view = useSyncExternalStore(store.subscribe, store.get);
    return <>
      <header className="handoff-header">
        <h2 id="development-approval-title">개발 승인 요청</h2>
        <a id="development-approval-inbox" className="tool" href={view.inbox}
          ref={element => { link = element; }}>개발 수신함</a>
      </header>
      <div className="handoff-body">
        <h3 id="development-approval-brief">{view.title}</h3>
        <p id="development-approval-target" className="screen-notes">{view.target}</p>
        <p id="development-approval-status" className="screen-notes" role="status">{view.status}</p>
        <pre id="development-approval-scope" className="development-request-gherkin" tabIndex={0}
          aria-label="개발지시서" hidden={view.scope === undefined}>{view.scope}</pre>
      </div>
      <footer className="handoff-actions" id="development-approval-actions" hidden={!view.awaiting}>
        <button type="button" id="development-approval-decline" className="secondary" value="declined"
          disabled={view.busy} onClick={() => decide('declined')}>반려</button>
        <button type="button" id="development-approval-accept" className="primary" value="approved"
          disabled={view.busy} onClick={() => decide('approved')}>개발 승인</button>
      </footer>
    </>;
  }

  flushSync(() => createRoot(dialog).render(<Approval />));
  return { set: store.set, focusInbox: () => link?.focus() };
}
