import type { FormEvent } from 'react';
import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { PolicyDocument } from '../../../../../lib/policy-document.mjs';
import { GherkinBody } from '../policy-review/document.tsx';
import { createStore } from '../view-store.ts';
import type { PolicyStory } from '../../../../../lib/policy-story.mjs';
import { PolicyStoryFacts } from '../policy-review/render.tsx';

export type WorkbenchStage = 'story' | 'policy' | 'request';
export type WorkbenchPolicy = {
  title: string; source: string; digest: string; story?: PolicyStory | null; approvedAt?: string | null;
  tasks: { frameId: string; contribution?: string; instruction: string }[];
};
export type WorkbenchDiscussion = {
  history: { role: string; text: string }[];
  proposal?: { story: PolicyStory; journey: string[]; digest: string } | null;
};
export type WorkbenchPreview = {
  brief: { title: string; repository?: string; digest: string; batch?: { tasks: { frameId: string; instruction: string }[] } };
};
export type WorkbenchScenarios = { text: string } | { document: PolicyDocument; source: string };

export type WorkbenchView = {
  project: string;
  screens: string[];
  scopeOpen: boolean;
  journeyOpen: boolean;
  sourceOpen: boolean;
  stage: WorkbenchStage;
  busy: boolean;
  requirement: string;
  policy?: WorkbenchPolicy | null;
  stale: boolean;
  discussion?: WorkbenchDiscussion | null;
  preview?: WorkbenchPreview;
  receiptHref?: string;
  titles: Record<string, string>;
  status: string;
  statusError: boolean;
  guidance: string;
  scenarios?: WorkbenchScenarios;
};

export type WorkbenchActions = {
  close(): void;
  stage(stage: WorkbenchStage): void;
  submit(): void;
  refine(): void;
  draft(): void;
  policy(): void;
  approve(): void;
  request(): void;
  send(): void;
  copy(button: HTMLButtonElement): void;
};

const initial: WorkbenchView = {
  project: '', screens: [], scopeOpen: true, journeyOpen: true, sourceOpen: false, stage: 'story', busy: false,
  requirement: '', stale: false, titles: {}, status: '', statusError: false, guidance: '',
};

const stages = [['story', '스토리 협의', '1'], ['policy', '정책 검토', '2'], ['request', '개발 요청', '3']] as const;

export const isWorkbenchApproved = (view: Pick<WorkbenchView, 'policy' | 'stale'>) => Boolean(view.policy?.approvedAt && !view.stale);
export function workbenchPolicyStatus(view: Pick<WorkbenchView, 'policy' | 'stale'>) {
  if (view.stale) return '화면 변경 · 재검토 필요';
  if (isWorkbenchApproved(view)) return '정책 승인됨';
  return view.policy ? '정책 승인 대기' : '';
}

export function mountBatchWorkView(dialog: HTMLDialogElement, actions: WorkbenchActions) {
  const store = createStore<WorkbenchView>(initial);

  function Workbench() {
    const view = useSyncExternalStore(store.subscribe, store.get);
    const { policy, stage, busy, discussion, preview, receiptHref } = view;
    const onStory = stage === 'story';
    const onPolicy = stage === 'policy';
    const onRequest = stage === 'request';
    const proposal = discussion?.proposal;
    const approved = isWorkbenchApproved(view);
    const writing = Boolean(view.requirement.trim());
    const openPolicy = onRequest && !approved && Boolean(policy);
    const brief = preview?.brief;
    const facts = brief ? [['전달 대상', '에이전트 수신함'], ['대상 저장소', brief.repository || '이 프로젝트'],
      ['정책 버전', brief.digest.slice(0, 12)]] : [];
    const submit = (event: FormEvent) => { event.preventDefault(); actions.submit(); };
    return <>
      <header className="workbench-header">
        <div>
          <h2 id="batch-work-title">선택한 화면의 공통 정책</h2>
          <p id="batch-work-project" className="screen-notes">{view.project}</p>
        </div>
        <button type="button" id="batch-work-close" className="tool" disabled={busy} onClick={actions.close}
          ref={element => { element?.setAttribute('autofocus', ''); }}>닫기</button>
      </header>
      <nav className="workbench-steps" aria-label="공통 정책 작성 단계">
        <ol>{stages.map(([key, label, number]) => (
          <li key={key}><button type="button" data-workbench-stage={key} aria-controls={`batch-work-stage-${key}`}
            aria-current={stage === key ? 'step' : undefined} disabled={busy} onClick={() => actions.stage(key)}>
            <span aria-hidden="true">{number}</span>{label}</button></li>
        ))}</ol>
      </nav>
      <div className="workbench-layout">
        <aside className="workbench-scope" aria-labelledby="batch-work-targets-title">
          <details id="batch-work-scope" open={view.scopeOpen} onToggle={event => store.set({ scopeOpen: event.currentTarget.open })}>
            <summary><span id="batch-work-targets-title">대상 화면</span>
              <span id="batch-work-screen-count" className="workbench-count">{view.screens.length}개</span></summary>
            <ul id="batch-work-screens" className="batch-work-screens">
              {view.screens.map((title, index) => <li key={index}>{title}</li>)}
            </ul>
          </details>
          <div className="workbench-version" id="batch-work-version" hidden={!policy}>
            <h3>저장된 정책</h3>
            <p id="batch-work-version-title">{policy?.title}</p>
            <p id="batch-work-version-digest" className="screen-notes">{policy ? '버전 ' + policy.digest.slice(0, 12) : ''}</p>
            <span id="batch-work-version-status" className="workbench-badge" data-approved={String(approved)}>{workbenchPolicyStatus(view)}</span>
          </div>
        </aside>
        <div className="workbench-main" id="batch-work-main" aria-busy={busy}>
          <section id="batch-work-stage-story" aria-labelledby="batch-work-discussion-title" className="workbench-stage" hidden={!onStory}>
            <div className="workbench-stage-heading">
              <h3 id="batch-work-discussion-title" tabIndex={-1}>사용자 스토리</h3>
              <p className="screen-notes" id="batch-work-story-intro" hidden={Boolean(proposal)}>
                누가 어떤 일을 마치려는지, 마지막에 어떤 결과를 얻어야 하는지 적어 주세요.</p>
            </div>
            <section id="batch-work-proposal" className="policy-story workbench-story-note" aria-labelledby="batch-work-proposal-title" hidden={!proposal}>
              <h4 id="batch-work-proposal-title" tabIndex={-1}>제안된 사용자 스토리</h4>
              <dl id="batch-work-proposal-facts" className="specs"><PolicyStoryFacts story={proposal?.story} /></dl>
              <details id="batch-work-story-journey" open={view.journeyOpen} onToggle={event => store.set({ journeyOpen: event.currentTarget.open })}>
                <summary>사용 흐름</summary>
                <ol id="batch-work-proposal-journey" className="policy-story-journey">
                  {(proposal?.journey ?? []).map((step, index) => <li key={index}>{step}</li>)}
                </ol>
              </details>
            </section>
            <section id="batch-work-discussion" aria-label="캔버스 AI와 나눈 대화" hidden={!discussion?.history.length}>
              <ol id="batch-work-history" className="batch-story-history" aria-label="사용자 스토리 대화">
                {(discussion?.history ?? []).map((message, index) => (
                  <li key={index} data-role={message.role}>
                    <strong>{message.role === 'user' ? '나' : '캔버스 AI'}</strong>
                    <p>{message.text}</p>
                  </li>
                ))}
              </ol>
            </section>
            <form id="batch-work-form" className="batch-work-form" hidden={!onStory} onSubmit={submit}>
              <label htmlFor="batch-work-requirement">사용자 스토리와 공통 요구사항</label>
              <textarea id="batch-work-requirement" rows={3} maxLength={3500} aria-describedby="batch-work-story-intro" required
                value={view.requirement} disabled={busy} onChange={event => store.set({ requirement: event.currentTarget.value })} />
              <button type="submit" id="batch-work-discuss" className={proposal ? 'secondary' : 'primary'}
                disabled={busy || !writing}>AI와 스토리 정리</button>
            </form>
          </section>
          <section id="batch-work-stage-policy" aria-labelledby="batch-work-policy-heading" className="workbench-stage" hidden={!onPolicy}>
            <div className="workbench-stage-heading">
              <h3 id="batch-work-policy-heading" tabIndex={-1}>공통 정책 검토</h3>
              <p className="screen-notes" id="batch-work-policy-empty" hidden={Boolean(policy)}>
                사용자 스토리를 확인한 뒤 공통 정책 초안을 만들 수 있습니다.</p>
            </div>
            <section id="batch-work-review" className="batch-work-review" hidden={!policy}>
              <h4 id="batch-work-policy-title">{policy?.title}</h4>
              <section id="batch-work-story" className="policy-story workbench-story-note" aria-labelledby="batch-work-story-title" hidden={!policy?.story}>
                <h5 id="batch-work-story-title">이 정책의 사용자 가치</h5>
                <dl id="batch-work-story-facts" className="specs"><PolicyStoryFacts story={policy?.story} /></dl>
              </section>
              <section aria-labelledby="batch-work-tasks-title">
                <h5 id="batch-work-tasks-title">사용 흐름과 화면별 작업</h5>
                <dl id="batch-work-tasks" className="workbench-tasks">
                  {(policy?.tasks ?? []).map((task, index) => (
                    <div key={index}>
                      <dt>{view.titles[task.frameId]}</dt>
                      <dd>{task.contribution ? <p>{task.contribution}</p> : null}<p>{task.instruction}</p></dd>
                    </div>
                  ))}
                </dl>
              </section>
              <section aria-labelledby="batch-work-scenarios-title">
                <h5 id="batch-work-scenarios-title">검증 시나리오</h5>
                <div id="batch-work-scenarios" className="policy-document-content" aria-live="polite">
                  {view.scenarios && ('text' in view.scenarios ? view.scenarios.text
                    : <GherkinBody policy={{ ...view.scenarios.document, description: '' }} source={view.scenarios.source} level={6} />)}
                </div>
                <details id="batch-work-source-detail" open={view.sourceOpen} onToggle={event => store.set({ sourceOpen: event.currentTarget.open })}>
                  <summary>Gherkin 원문 보기</summary>
                  <button type="button" id="batch-work-copy" className="tool"
                    onClick={event => actions.copy(event.currentTarget)}>원문 복사</button>
                  <pre id="batch-work-source" className="development-request-gherkin" tabIndex={0}>{policy?.source}</pre>
                </details>
              </section>
            </section>
          </section>
          <section id="batch-work-stage-request" aria-labelledby="batch-work-request-heading" className="workbench-stage" hidden={!onRequest}>
            <div className="workbench-stage-heading">
              <h3 id="batch-work-request-heading" tabIndex={-1}>개발 요청 검토</h3>
              <p id="batch-work-request-guidance" className="screen-notes">{view.guidance}</p>
            </div>
            <div id="batch-work-request-summary" className="policy-story workbench-story-note" hidden={!onRequest || !approved || !preview}>
              <h4 id="batch-work-request-title">{brief?.title}</h4>
              <dl id="batch-work-request-facts" className="specs">
                {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
              </dl>
              <ul id="batch-work-request-scope" className="workbench-request-scope">
                {(brief?.batch?.tasks ?? []).map((task, index) => (
                  <li key={index}><strong>{view.titles[task.frameId]}</strong><p>{task.instruction}</p></li>
                ))}
              </ul>
            </div>
          </section>
        </div>
      </div>
      <footer className="workbench-footer">
        <p id="batch-work-status" className={'screen-notes' + (view.statusError ? ' error' : '')} role="status">{view.status}</p>
        <div className="workbench-actions">
          <button type="button" className="secondary" id="batch-work-policy" disabled={busy}
            hidden={!(onPolicy && !policy || onRequest && !approved)} onClick={actions.policy}>
            {openPolicy ? '공통 정책 검토' : '공통 정책 작성'}</button>
          <button type="button" className="secondary" id="batch-work-refine" disabled={busy}
            hidden={!onStory || !proposal} onClick={actions.refine}>스토리 수정</button>
          <button type="button" className="primary" id="batch-work-generate" disabled={busy || writing}
            hidden={!onStory || !proposal} onClick={actions.draft}>이 스토리로 공통 정책 초안 만들기</button>
          <button type="button" className="primary" id="batch-work-approve" disabled={busy}
            hidden={!onPolicy || !policy || approved || view.stale} onClick={actions.approve}>이 공통 정책 승인</button>
          <button type="button" className="primary" id="batch-work-request" disabled={busy}
            hidden={!onPolicy || !approved} onClick={actions.request}>묶음 개발 요청 검토</button>
          <button type="button" className="primary" id="batch-work-send" disabled={busy}
            hidden={!onRequest || !approved || !preview || Boolean(receiptHref)} onClick={actions.send}>개발 요청 한 건 보내기</button>
          <a className="secondary" id="batch-work-receipt" href={receiptHref}
            hidden={!onRequest || !receiptHref}>개발 요청 상세 보기</a>
        </div>
      </footer>
    </>;
  }

  flushSync(() => createRoot(dialog).render(<Workbench />));
  return {
    get: store.get,
    set: store.set,
    /** Focuses an element by id inside the dialog (headings, textarea) without scrolling. */
    focus(id: string) { dialog.querySelector<HTMLElement>('#' + id)?.focus({ preventScroll: true }); },
    scrollMain(top = 0) { const main = dialog.querySelector('#batch-work-main'); if (main) main.scrollTop = top; },
    scrollHistoryToEnd() {
      const history = dialog.querySelector('#batch-work-history');
      if (history) history.scrollTop = history.scrollHeight;
    },
  };
}
export type WorkbenchMount = ReturnType<typeof mountBatchWorkView>;
