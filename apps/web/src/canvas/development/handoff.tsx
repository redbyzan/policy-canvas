import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { createStore } from '../view-store.ts';

type Status = { status: string; error: boolean };
type Preview = { repository: string; screen: string; build: string; design: string; review: string; title: string; files: readonly string[] };
type Link = { label: string; href?: string };
type Result = { number: string | number; commit?: string; links: readonly Link[]; tracking: string };
type HandoffView = Status & { preview?: Preview; result?: Result; retry: boolean; sending: boolean };

export function mountGitHubHandoffView(dialog: HTMLDialogElement, actions: {
  close: () => void;
  retry: () => void;
  confirm: () => void;
}) {
  const store = createStore<HandoffView>({ status: '', error: false, retry: false, sending: false });

  function Handoff() {
    const { status, error, preview, result, retry, sending } = useSyncExternalStore(store.subscribe, store.get);
    const files = preview?.files ?? [];
    return <>
      <header className="handoff-header">
        <h2 id="handoff-dialog-title">개발 요청 보내기</h2>
        <button type="button" id="handoff-dialog-close" className="tool" aria-label="개발 요청 닫기" onClick={actions.close}>닫기</button>
      </header>
      <div className="handoff-body">
        <StatusText id="handoff-status" status={status} error={error} />
        <dl className="specs" id="handoff-facts" hidden={!preview}>
          <div><dt>대상 저장소</dt><dd id="handoff-repository">{preview?.repository}</dd></div>
          <div><dt>화면</dt><dd id="handoff-screen">{preview?.screen}</dd></div>
          <div><dt>화면 버전</dt><dd id="handoff-build">{preview?.build}</dd></div>
          <div><dt>디자인</dt><dd id="handoff-design">{preview?.design}</dd></div>
          <div><dt>전달용 수동 확인</dt><dd id="handoff-review-note">{preview?.review}</dd></div>
        </dl>
        <section id="handoff-policy" hidden={!preview}>
          <h3>정책</h3>
          <p id="handoff-policy-title" className="handoff-policy-title">{preview?.title}</p>
          <div id="handoff-gherkin" aria-label="개발 요청에 포함된 정책" className="policy-document-content" />
        </section>
        <section id="handoff-files-section" hidden={!files.length}>
          <h3>파일 <span id="handoff-file-count">{files.length ? files.length + '개' : ''}</span></h3>
          <ul id="handoff-files" className="handoff-files" aria-label="개발 요청 파일 미리보기">
            {files.map((file, index) => <li key={index}>{file}</li>)}
          </ul>
        </section>
        <div id="handoff-result" className="handoff-result" hidden={!result}>
          {result && <>
            <p className="handoff-result-heading">{'개발 요청 #' + result.number + '을 보냈습니다.'}</p>
            {result.commit && <p className="screen-notes">{'커밋 ' + result.commit}</p>}
            <p className="handoff-result-links">
              {result.links.map(link => link.href
                ? <a key={link.label} href={link.href} target="_blank" rel="noopener noreferrer">{link.label}</a>
                : <span key={link.label}>{link.label}</span>)}
              <a href={result.tracking}>개발 요청 보기</a>
            </p>
          </>}
        </div>
      </div>
      <footer className="handoff-actions">
        <button type="button" id="handoff-cancel" className="secondary" hidden={Boolean(result)} disabled={sending} onClick={actions.close}>취소</button>
        <button type="button" id="handoff-retry" className="secondary" hidden={!retry} onClick={actions.retry}>다시 시도</button>
        <button type="button" id="handoff-confirm" className="primary" hidden={!preview && !result} disabled={sending} onClick={actions.confirm}>
          {result ? '닫기' : '개발 요청 확정'}
        </button>
      </footer>
    </>;
  }

  flushSync(() => createRoot(dialog).render(<Handoff />));
  return { set: store.set };
}

type ReviewView = Status & { source: string; observed: string; sending: boolean; ready: boolean };
export function mountHandoffReviewView(dialog: HTMLDialogElement, actions: {
  close: () => void;
  change: (text: string) => void;
  finish: () => void;
}) {
  const store = createStore<ReviewView>({ status: '', error: false, source: '', observed: '', sending: false, ready: false });

  function Review() {
    const view = useSyncExternalStore(store.subscribe, store.get);
    return <>
      <header className="handoff-header">
        <h2 id="handoff-review-dialog-title">전달용 프로토타입 수동 확인</h2>
        <button type="button" id="handoff-review-dialog-close" className="tool" aria-label="전달용 수동 확인 닫기" onClick={actions.close}>닫기</button>
      </header>
      <div className="handoff-body">
        <StatusText id="handoff-review-status" status={view.status} error={view.error} />
        <details open>
          <summary>승인 정책 내용</summary>
          <div id="handoff-review-gherkin" aria-label="승인 정책 내용" className="policy-document-content" />
        </details>
        <iframe id="handoff-review-frame" title="검수할 프로토타입" sandbox="allow-scripts allow-forms"
          src={view.source || 'about:blank'} hidden={!view.source} />
        <label className="handoff-observed-label" htmlFor="handoff-review-observed">확인한 동작과 결과 (1~400자)</label>
        <textarea id="handoff-review-observed" rows={3} minLength={1} maxLength={400}
          placeholder="프로토타입에서 확인한 동작과 결과를 적어 주세요."
          value={view.observed} onInput={event => actions.change(event.currentTarget.value)} />
      </div>
      <footer className="handoff-actions">
        <button type="button" id="handoff-review-cancel" className="secondary" disabled={view.sending} onClick={actions.close}>취소</button>
        <button type="button" id="handoff-review-finish" className="primary"
          disabled={view.sending || !view.ready || !view.observed.trim()} onClick={actions.finish}>수동 확인 기록</button>
      </footer>
    </>;
  }

  flushSync(() => createRoot(dialog).render(<Review />));
  return { set: store.set };
}

function StatusText({ id, status, error }: Status & { id: string }) {
  return <p id={id} className={error && status ? 'screen-notes error' : 'screen-notes'} role="status" hidden={!status}>{status}</p>;
}
