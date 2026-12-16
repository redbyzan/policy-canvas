import { useLayoutEffect, useRef, useSyncExternalStore, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { createStore } from '../view-store.ts';

type EvidenceFile = { id: string; name: string; mime: string };
type RequestDetail = {
  id: string;
  label: string;
  instruction: string;
  source: string;
  showSource: boolean;
  files: readonly EvidenceFile[];
};
type InboxView = {
  requests: readonly { id: string; title: string }[];
  selected: string;
  status: string;
  detail?: RequestDetail;
  feedback: string;
  attaching: boolean;
};
type Actions = {
  select: (id: string) => void;
  fileUrl: (requestId: string, fileId: string) => string;
  attach: (input: { path: string; file?: File }, form: HTMLFormElement) => void;
};

export function mountDevelopmentInboxView(dialog: HTMLDialogElement, actions: Actions) {
  const store = createStore<InboxView>({ requests: [], selected: '', status: '', feedback: '', attaching: false });

  function EvidenceForm({ feedback, attaching }: Pick<InboxView, 'feedback' | 'attaching'>) {
    const path = useRef<HTMLInputElement>(null);
    const file = useRef<HTMLInputElement>(null);

    function submit(event: FormEvent<HTMLFormElement>) {
      event.preventDefault();
      actions.attach({ path: path.current?.value.trim() ?? '', file: file.current?.files?.[0] }, event.currentTarget);
    }

    return <details className="development-evidence-add">
      <summary>검수 자료 추가</summary>
      <form id="development-evidence-form" noValidate onSubmit={submit}>
        <label className="canvas-create-field">
          프로젝트 안의 파일 경로
          <input id="development-evidence-path" type="text" maxLength={4096} spellCheck={false}
            placeholder="예: reports/검수보고.html" ref={path}
            onInput={event => { if (event.currentTarget.value.trim() && file.current) file.current.value = ''; }} />
        </label>
        <label className="canvas-create-field">
          또는 파일 선택
          <input id="development-evidence-file" type="file" accept=".html,.htm,.png,.jpg,.jpeg,.webp" ref={file}
            onChange={event => { if (event.currentTarget.files?.length && path.current) path.current.value = ''; }} />
        </label>
        <p className="screen-notes">HTML 보고서와 PNG, JPEG, WebP 이미지를 첨부할 수 있습니다. 파일당 최대 8MB입니다.</p>
        <button id="development-evidence-submit" className="secondary" type="submit" disabled={attaching}>검수 자료 첨부</button>
        <p className="screen-notes" id="development-evidence-status" role="status">{feedback}</p>
      </form>
    </details>;
  }

  function Inbox() {
    const view = useSyncExternalStore(store.subscribe, store.get);
    const select = useRef<HTMLSelectElement>(null);
    useLayoutEffect(() => {
      if (select.current) select.current.value = view.selected;
    }, [view.selected, view.requests]);
    return <>
      <header className="handoff-header">
        <h2 id="development-inbox-title">개발 수신함</h2>
        <button id="close-development-inbox" type="button" className="tool" onClick={() => dialog.close()}
          ref={button => button?.setAttribute('autofocus', '')}>닫기</button>
      </header>
      <div className="handoff-body">
        <label className="canvas-create-field" id="development-inbox-select-field" hidden={!view.requests.length}>
          받은 개발 요청
          <select id="development-inbox-select" ref={select} onChange={event => actions.select(event.currentTarget.value)}>
            {view.requests.map(entry => <option key={entry.id} value={entry.id}>{entry.title}</option>)}
          </select>
        </label>
        <p className="screen-notes" id="development-inbox-status" role="status">{view.status}</p>
        <section id="development-inbox-detail" hidden={!view.detail} aria-label="개발 요청 상세">
          {view.detail && <Request key={view.detail.id} detail={view.detail} feedback={view.feedback} attaching={view.attaching} />}
        </section>
      </div>
    </>;
  }

  function Request({ detail, feedback, attaching }: { detail: RequestDetail } & Pick<InboxView, 'feedback' | 'attaching'>) {
    return <>
      <p className="screen-notes" id="development-inbox-request-info">{detail.label}</p>
      <p id="development-inbox-instruction" hidden={!detail.instruction}>{detail.instruction}</p>
      <details id="development-inbox-source" hidden={!detail.showSource}>
        <summary>요청 원문</summary>
        <pre id="development-inbox-description" className="development-request-gherkin" tabIndex={0}>{detail.source}</pre>
      </details>
      <h3>검수 자료</h3>
      <p className="screen-notes" id="development-inbox-empty" hidden={detail.files.length > 0}>첨부된 검수 자료가 없습니다.</p>
      <ul id="development-inbox-files" className="development-evidence-list" aria-label="첨부한 검수 자료">
        {detail.files.map(file => {
          const href = actions.fileUrl(detail.id, file.id);
          return <li key={file.id}>
            <a href={href} target="_blank" rel="noopener">{file.name}</a>
            {file.mime.startsWith('image/') && <img alt={file.name} src={href} loading="lazy" />}
          </li>;
        })}
      </ul>
      <EvidenceForm feedback={feedback} attaching={attaching} />
    </>;
  }

  flushSync(() => createRoot(dialog).render(<Inbox />));
  return { set: store.set, get: store.get };
}
