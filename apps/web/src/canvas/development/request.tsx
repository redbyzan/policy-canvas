import type { MouseEvent } from 'react';
import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { createStore } from '../view-store.ts';

type Channel = 'inbox' | 'file' | 'github';

type View = {
  channel: Channel;
  status: string;
  error: boolean;
  sending: boolean;
  project: string;
  repository: string;
  screen: string;
  build: string;
  digest: string;
  verification: string;
  requirements: string;
  policy?: { title: string; source: string };
  policyLink?: { label: string; href: string };
  canSend: boolean;
  canGitHub: boolean;
  githubDisabled: boolean;
  canDownload: boolean;
  receipt?: { id: string; href: string; note: string };
};

type Actions = {
  close(): void;
  select(channel: 'inbox' | 'file' | 'github'): void;
  policy(event: MouseEvent<HTMLAnchorElement>): void;
  send(): void;
  copy(button: HTMLButtonElement): void;
  download(): void;
  github(): void;
};

const initial: View = {
  channel: 'inbox', status: '', error: false, sending: false,
  project: '', repository: '', screen: '', build: '', digest: '', verification: '', requirements: '',
  canSend: false, canGitHub: false, githubDisabled: false, canDownload: false,
};

export function mountDevelopmentRequestView(dialog: HTMLDialogElement, actions: Actions) {
  const store = createStore<View>(initial);
  let details: HTMLAnchorElement | null = null;

  function Request() {
    const view = useSyncExternalStore(store.subscribe, store.get);
    const facts = view.project !== '';
    return <>
      <header className="handoff-header">
        <h2 id="development-request-title">개발 요청</h2>
        <button type="button" id="development-request-close" className="tool" disabled={view.sending}
          ref={button => button?.setAttribute('autofocus', '')} onClick={() => actions.close()}>닫기</button>
      </header>
      <div className="handoff-body">
        <p id="development-request-status" className={view.error ? 'screen-notes error' : 'screen-notes'} role="status" hidden={!view.status}>{view.status}</p>
        <div className="development-channel">
          <label htmlFor="development-request-channel">전달 방법</label>
          <select id="development-request-channel" value={view.channel} disabled={view.sending}
            onChange={event => actions.select(event.currentTarget.value as Channel)}>
            <option value="inbox">에이전트 수신함</option>
            <option value="github">GitHub 이슈</option>
            <option value="file">JSON 파일</option>
          </select>
        </div>
        <dl className="specs" id="development-request-facts" hidden={!facts}>
          <div><dt>전달 대상</dt><dd id="development-request-project">{view.project}</dd></div>
          <div><dt>대상 저장소</dt><dd id="development-request-repository">{view.repository}</dd></div>
          <div><dt>화면</dt><dd id="development-request-screen">{view.screen}</dd></div>
          <div><dt>화면 버전</dt><dd id="development-request-build">{view.build}</dd></div>
          <div><dt>정책 버전</dt><dd id="development-request-digest">{view.digest}</dd></div>
          <div><dt>포함하는 검수</dt><dd id="development-request-verification">{view.verification}</dd></div>
          <div><dt>전달 요건</dt><dd id="development-request-requirements">{view.requirements}</dd></div>
        </dl>
        <section id="development-request-policy" hidden={!view.policy}>
          <h3 id="development-request-policy-title">{view.policy?.title ?? ''}</h3>
          <pre id="development-request-gherkin" className="development-request-gherkin" tabIndex={0} aria-label="승인된 Gherkin 원문">{view.policy?.source ?? ''}</pre>
        </section>
        <div id="development-request-receipt" className="handoff-result" hidden={!view.receipt}>
          <p className="handoff-result-heading">프로젝트 전송함에 기록했습니다.</p>
          <code id="development-request-id">{view.receipt?.id ?? ''}</code>
          <p className="screen-notes" id="development-request-receipt-note">{view.receipt?.note ?? ''}</p>
          <a id="development-request-details" className="secondary" href={view.receipt?.href}
            ref={element => { details = element; }}>요청 상세 보기</a>
          <button type="button" id="development-request-copy" className="secondary"
            onClick={event => actions.copy(event.currentTarget)}>에이전트에 붙여넣을 문구 복사</button>
        </div>
      </div>
      <footer className="handoff-actions" id="development-request-actions" hidden={!facts}>
        <a id="development-request-policy-link" className="secondary" hidden={!view.policyLink}
          href={view.policyLink?.href} onClick={event => actions.policy(event)}>{view.policyLink?.label ?? '정책 검토 열기'}</a>
        <button type="button" id="development-request-send" className="primary" hidden={!view.canSend}
          disabled={view.sending} onClick={() => actions.send()}>수신함에 보내기</button>
        <button type="button" id="development-request-github" className="primary" hidden={!view.canGitHub}
          disabled={view.githubDisabled} onClick={() => actions.github()}>GitHub 전송 내용 보기</button>
        <button type="button" id="development-request-download" className="primary" hidden={!view.canDownload}
          onClick={() => actions.download()}>JSON 파일 내려받기</button>
      </footer>
    </>;
  }

  flushSync(() => createRoot(dialog).render(<Request />));
  return {
    set(patch: Partial<View>) { store.set(patch); },
    focusReceipt() { details?.focus({ preventScroll: true }); },
  };
}
