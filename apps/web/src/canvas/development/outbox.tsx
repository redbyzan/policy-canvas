import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { createStore } from '../view-store.ts';

type Completion = { commit: string; files: readonly string[] };
type Row = {
  id: string;
  title: string;
  meta: string;
  status: string;
  completion?: Completion;
  change?: {
    description: string;
    instruction?: string;
    renderScope: (element: HTMLElement) => void;
    send?: { label: string; run: () => Promise<string> };
    copy?: (trigger: HTMLButtonElement) => Promise<void>;
  };
  review?: { label: string; run: () => Promise<void> };
  inboxUrl?: string;
};

type View = {
  title: string;
  status: string;
  rows: readonly Row[];
  batch: boolean;
};
type BatchAction = 'policy' | 'request';

export function mountDevelopmentOutboxView(dialog: HTMLDialogElement, onBatch: (action: BatchAction) => void) {
  const store = createStore<View>({ title: '', status: '', rows: [], batch: false });
  let list: HTMLUListElement | null = null;

  function Outbox() {
    const view = useSyncExternalStore(store.subscribe, store.get);
    return <>
      <header className="handoff-header">
        <h2 id="development-outbox-title">{view.title}</h2>
        <button id="close-development-outbox" type="button" className="tool" onClick={() => dialog.close()}
          ref={button => button?.setAttribute('autofocus', '')}>닫기</button>
      </header>
      <div className="handoff-body">
        <p id="development-outbox-status" className="screen-notes" role="status" hidden={!view.status}>{view.status}</p>
        <ul id="development-outbox-list" className="development-outbox-list" aria-label="개발지시서 전송 상태"
          ref={element => { list = element; }}>
          {view.rows.map(row => <RequestRow key={row.id} row={row} />)}
        </ul>
      </div>
      <footer id="development-outbox-actions" className="handoff-actions" hidden={!view.batch}>
        <button type="button" className="secondary" data-batch-action="policy" aria-haspopup="dialog" onClick={() => onBatch('policy')}>정책 작성</button>
        <button type="button" className="primary" data-batch-action="request" aria-haspopup="dialog" onClick={() => onBatch('request')}>새 개발 요청</button>
      </footer>
    </>;
  }

  function RequestRow({ row }: { row: Row }) {
    const [reviewing, setReviewing] = useState(false);
    async function review() {
      if (!row.review || reviewing) return;
      setReviewing(true);
      try { await row.review.run(); }
      finally { setReviewing(false); }
    }
    return <li data-request-id={row.id}>
      <div><strong>{row.title}</strong><small>{row.meta}</small></div>
      <span className="badge">{row.status}</span>
      {row.change && <ChangePanel change={row.change} completion={row.completion} />}
      {row.review && <button type="button" className="secondary" disabled={reviewing} onClick={() => void review()}>{row.review.label}</button>}
      {row.inboxUrl && <a href={row.inboxUrl}>수신함에서 열기</a>}
    </li>;
  }

  function ChangePanel({ change, completion }: { change: NonNullable<Row['change']>; completion?: Completion }) {
    const scope = useRef<HTMLDivElement>(null);
    const summary = useRef<HTMLElement>(null);
    const [copyText, setCopyText] = useState('개발 승인 요청 문구 복사');
    const { renderScope } = change;
    useLayoutEffect(() => { if (scope.current) renderScope(scope.current); }, [renderScope]);
    return <details className="screen-change-outbox">
      <summary ref={summary}>개발 작업 범위 보기</summary>
      <p className="screen-notes">{change.description}</p>
      <div ref={scope} />
      {change.instruction && <><h3>작업지시</h3><p className="screen-notes outbox-instruction">{change.instruction}</p></>}
      {change.send && <SendButton key={change.send.label} action={change.send}
        onSent={() => { if (dialog.open) summary.current?.focus(); }} />}
      {change.copy && <button type="button" className="secondary" onClick={event => {
        if (change.copy) void change.copy(event.currentTarget).then(() => setCopyText('복사됨'), () => setCopyText('복사 실패 · 다시 시도'));
      }}>{copyText}</button>}
      {completion && <div className="development-completion">
        <h3>구현 커밋</h3>
        <code>{completion.commit}</code>
        <ul>{completion.files.map(file => <li key={file}>{file}</li>)}</ul>
      </div>}
    </details>;
  }

  function SendButton({ action, onSent }: { action: NonNullable<NonNullable<Row['change']>['send']>; onSent: () => void }) {
    const [state, setState] = useState({ busy: false, sent: false, feedback: '' });
    async function send() {
      if (state.busy || state.sent) return;
      setState({ busy: true, sent: false, feedback: '개발 요청을 보내는 중입니다.' });
      try {
        const feedback = await action.run();
        setState({ busy: false, sent: true, feedback });
        onSent();
      } catch (error) {
        setState({ busy: false, sent: false, feedback: error instanceof Error ? error.message : String(error) });
      }
    }
    return <>
      <button type="button" className="primary" disabled={state.busy} hidden={state.sent} onClick={() => void send()}>{action.label}</button>
      <p role="status" className="screen-notes">{state.feedback}</p>
    </>;
  }

  flushSync(() => createRoot(dialog).render(<Outbox />));
  return {
    set: store.set,
    isReading: () => Boolean(list?.querySelector(':scope > li > details[open]') || list?.contains(document.activeElement)),
    updateRows(items: ReadonlyMap<string, Pick<Row, 'status' | 'completion'>>) {
      const current = store.get().rows;
      const rows = current.map(row => {
        const item = items.get(row.id);
        if (!item) return row;
        const completion = row.completion ?? item.completion;
        return row.status === item.status && row.completion === completion ? row : { ...row, status: item.status, completion };
      });
      if (rows.some((row, index) => row !== current[index])) store.set({ rows });
    },
  };
}
