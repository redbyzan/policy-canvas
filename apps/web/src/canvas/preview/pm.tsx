import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { createStore } from '../view-store.ts';

type Mode = 'send' | 'no-reply' | 'compare';
type Version = 'before' | 'after';
type Step = 'loading' | 'ready' | 'sent' | 'answered' | 'missing' | 'unavailable';
type ReviewView = {
  visible: boolean;
  buildVersion: string;
  policyVersion: string;
  spacing?: { before: number; after: number };
  session?: { mode: Mode; step: Step; version: Version };
};
type ReviewActions = {
  launch: (mode: Mode) => void;
  close: () => void;
  compare: (version: Version) => void;
};

const initial: ReviewView = { visible: false, buildVersion: '', policyVersion: '' };

export function mountPmReview(host: HTMLElement, actions: ReviewActions) {
  const store = createStore(initial);

  function Review() {
    const { visible, buildVersion, policyVersion, spacing, session } = useSyncExternalStore(store.subscribe, store.get);
    const mode = session?.mode;
    const step = session?.step;
    const running = Boolean(mode && mode !== 'compare');
    const comparison = mode === 'compare';
    const after = comparison && session?.version === 'after';
    const status = step && {
      loading: '검토 화면을 불러오는 중입니다.',
      ready: mode === 'no-reply' ? '답변이 없는 상황입니다. 메시지를 보내 보세요.' : '캔버스에서 메시지를 입력하고 보내기를 누르세요.',
      sent: '말풍선이 표시됐습니다. 답변을 기다립니다.',
      answered: '이 합성 대화에서 표시 순서를 확인했습니다.',
      missing: '이 실행에서 같은 대화의 답변을 확인하지 못했습니다.',
      unavailable: '현재 화면 버전에서 시나리오를 열지 못했습니다.',
    }[step];
    const messageShown = step === 'sent' || step === 'answered' || step === 'missing';
    return <section className="pm-review" id="pm-review" aria-label="화면 검토 시범" hidden={!visible}>
      <div className="pm-build">
        <span className="badge">검토 시범 · 합성 데이터</span>
        <span id="pm-build-label">{after && spacing ? '비교용 시안 · 아래 여백 ' + spacing.after + 'px' : '현재 기준 화면'}</span>
        <span id="pm-build-version">{buildVersion}</span>
      </div>
      <section className="pm-task" aria-labelledby="pm-send-title">
        <h2 id="pm-send-title">메시지 전송 순서</h2>
        <p className="screen-notes">보낸 말풍선이 먼저 뜨고, 답변이 같은 대화에 이어집니다.</p>
        <div className="policy-actions pm-actions">
          <button className="primary" type="button" id="pm-run" onClick={() => actions.launch(mode === 'no-reply' ? 'no-reply' : 'send')}>
            {running ? '다시 실행' : '시나리오 실행'}
          </button>
          <button className="secondary" type="button" id="pm-close-run" hidden={!running} onClick={actions.close}>실행 닫기</button>
        </div>
        <div id="pm-run-progress" className="pm-run-progress" hidden={!running}>
          <p id="pm-run-status" className="screen-notes" role="status">{status}</p>
          <ol className="pm-steps">
            <li><span>사용자 말풍선</span><strong id="pm-message-step" data-state={messageShown ? 'passed' : ''}>{messageShown ? '표시 확인' : '대기'}</strong></li>
            <li><span>같은 대화의 답변</span><strong id="pm-answer-step" data-state={step === 'answered' ? 'passed' : step === 'missing' ? 'missing' : ''}>
              {step === 'answered' ? '표시 확인' : step === 'missing' ? '미확인' : '대기'}
            </strong></li>
          </ol>
        </div>
        <details className="pm-source" id="pm-source-details">
          <summary>정책 내용 보기</summary>
          <p className="screen-notes">검토용 정책 초안 <span id="pm-policy-version">{policyVersion}</span></p>
          <div id="pm-source" aria-label="검토용 정책 내용" className="policy-document-content" />
        </details>
      </section>
      <section className="pm-task pm-design" aria-labelledby="pm-compare-title" hidden={!spacing}>
        <h2 id="pm-compare-title">입력창 아래 여백</h2>
        <p className="screen-notes" id="pm-spacing-label">{spacing && [spacing.before, spacing.after].join('px → ') + 'px'}</p>
        <button className="secondary" type="button" id="pm-compare" hidden={comparison && step !== 'unavailable'}
          onClick={() => actions.launch('compare')}>변경 비교</button>
        <div className="pm-version-actions" id="pm-compare-controls" hidden={!comparison}>
          <div className="policy-actions" role="group" aria-label="비교할 화면 버전">
            <button className="secondary" type="button" id="pm-before" aria-pressed={!after} disabled={step !== 'ready'} onClick={() => actions.compare('before')}>원본</button>
            <button className="secondary" type="button" id="pm-after" aria-pressed={after} disabled={step !== 'ready'} onClick={() => actions.compare('after')}>비교용 시안</button>
          </div>
          <button className="tool" type="button" id="pm-close-compare" onClick={actions.close}>비교 닫기</button>
        </div>
      </section>
      <details className="pm-examples">
        <summary>다른 실행 사례</summary>
        <button className="secondary" type="button" id="pm-no-reply" onClick={() => actions.launch('no-reply')}>답변이 오지 않는 사례 실행</button>
      </details>
      <p className="screen-notes pm-scope">이 시범에서 제품 테스트 미실행</p>
    </section>;
  }

  const root = createRoot(host);
  flushSync(() => root.render(<Review />));
  return store.set;
}
