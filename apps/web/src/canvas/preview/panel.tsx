import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { createStore } from '../view-store.ts';

export type PrototypeScenario = { id: string; title: string };
export type WorkflowPrototypeView = { title: string; summary: string; disabled: boolean; chatHref: string };
export type PrototypeView = {
  /** Scenarios of the selected screen; the selection resets to the first one whenever this list is replaced. */
  scenarios: readonly PrototypeScenario[];
  scenarioId: string;
  policyTitle: string;
  running: boolean;
  runHidden: boolean;
  busy: boolean;
  available: boolean;
  workflow?: WorkflowPrototypeView;
  registered?: { label: string; status: string; detail: string };
  approved?: { status: string };
  handoff?: { record: string };
};
export type PrototypeActions = {
  selectScenario: (id: string) => void;
  run: () => void;
  closeRun: () => void;
  showPolicy: () => void;
  openRegistered: () => void;
  startReview: () => void;
  openWorkflow: () => void;
  openHandoff: (trigger: HTMLButtonElement) => void;
};

const empty: PrototypeView = { scenarios: [], scenarioId: '', policyTitle: '', running: false, runHidden: false, busy: false, available: false };

export function mountPrototypePanel(host: HTMLElement, actions: PrototypeActions) {
  const store = createStore<PrototypeView>(empty);

  function Panel() {
    const view = useSyncExternalStore(store.subscribe, store.get);
    const { scenarios, workflow, registered, approved, handoff } = view;
    const scenario = scenarios.find(item => item.id === view.scenarioId);
    return <>
      <section id="workflow-prototype-panel" className="workflow-prototype-panel" aria-labelledby="workflow-prototype-name" hidden={!workflow}>
        <h2 id="workflow-prototype-name">{workflow?.title}</h2>
        <p className="screen-notes">합성 동작</p>
        <p id="workflow-prototype-summary" className="screen-notes" role="status">{workflow?.summary}</p>
        <div className="workflow-actions">
          <button type="button" id="run-workflow-prototype" className="primary" disabled={workflow?.disabled ?? false} onClick={actions.openWorkflow}>프로토타입 실행</button>
          <a id="workflow-prototype-chat" href={workflow?.chatHref}>제작 대화 열기</a>
        </div>
      </section>
      <p id="prototype-empty" className="screen-notes" hidden={view.available}>이 화면에 등록된 실행 시나리오가 없습니다.</p>
      <section id="review-prototype" className="section" hidden={!registered}>
        <div className="overview-card-heading"><h2 id="review-prototype-label">{registered?.label}</h2><span id="review-prototype-status">{registered?.status}</span></div>
        <p id="review-prototype-detail" className="screen-notes">{registered?.detail}</p>
        <p className="screen-notes">개발자가 등록한 로컬 프로토타입이 새 탭에서 실행됩니다.</p>
        <div className="policy-actions">
          <button type="button" id="open-review-prototype" className="secondary" disabled={!registered} onClick={actions.openRegistered}>새 탭에서 프로토타입 열기</button>
        </div>
      </section>
      <div id="prototype-options" className="prototype-options" hidden={!scenario}>
        <p className="screen-notes">합성 동작</p>
        <label htmlFor="scenario" id="scenario-label" hidden={scenarios.length < 2}>확인할 시나리오</label>
        <select id="scenario" hidden={scenarios.length < 2} value={view.scenarioId} onChange={event => actions.selectScenario(event.target.value)}>
          {scenarios.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select>
        <p id="scenario-name" className="scenario-name" hidden={scenarios.length !== 1}>{scenario?.title ?? ''}</p>
        <p id="prototype-policy-name" className="screen-notes">{scenario ? view.policyTitle : ''}</p>
        <p id="prototype-running" className="screen-notes" role="status" hidden={!view.running}>캔버스에서 프로토타입을 실행 중입니다.</p>
        <div className="policy-actions">
          <button type="button" id="run-example" className="primary" hidden={view.runHidden} disabled={view.busy || !scenario} onClick={actions.run}>프로토타입 실행</button>
          <button type="button" id="close-example" className="secondary" hidden={!view.running} onClick={actions.closeRun}>실행 닫기</button>
          <button type="button" id="show-prototype-policy" className="secondary" onClick={actions.showPolicy}>이 시나리오의 정책 보기</button>
        </div>
      </div>
      <section id="approved-prototype" className="section" hidden={!approved}>
        <h2>프로토타입 응답 확인</h2>
        <p id="approved-prototype-status" className="screen-notes">{approved?.status}</p>
        <button type="button" id="review" className="secondary" disabled={view.busy} onClick={actions.startReview}>응답 확인 시작</button>
      </section>
      <section id="handoff-review" className="section" hidden={!handoff}>
        <h2>전달용 프로토타입 수동 확인</h2>
        <p className="screen-notes">현재 승인 정책의 프로토타입을 확인하고 관찰을 기록합니다.</p>
        <p id="handoff-review-record" className="screen-notes" hidden={!handoff?.record}>{handoff?.record}</p>
        <button type="button" id="handoff-review-open" className="secondary" disabled={view.busy}
          onClick={event => actions.openHandoff(event.currentTarget)}>수동 확인 열기</button>
      </section>
    </>;
  }

  flushSync(() => createRoot(host).render(<Panel />));
  return { set: store.set, get: store.get };
}
