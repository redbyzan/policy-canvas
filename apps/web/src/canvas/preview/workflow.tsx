import { useRef, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { createStore } from '../view-store.ts';

export type WorkflowCaseDef = {
  id: string; label: string; inputs: readonly string[]; path: readonly string[];
  expected: { error?: boolean; complete?: boolean };
};
export type WorkflowEdgeDef = {
  id: string; from: string; to: string; cases: readonly string[]; kind: 'ok' | 'error'; d: string; label: string;
};
export type WorkflowMachineConfig = {
  cases: readonly WorkflowCaseDef[];
  edges: readonly WorkflowEdgeDef[];
  states: readonly { id: string; label: string }[];
  nodeBox: Readonly<Record<string, readonly [number, number]>>;
  inputLabels: Readonly<Record<string, string>>;
  caseText: (flags: unknown) => string;
};
export type WorkflowCaseResult = { passed: boolean; text: string };
export type WorkflowMachineView = {
  selected: string;
  /** Current state id highlighted only when the prototype reports live transitions. */
  actual: string;
  live: boolean;
  /** Edge id of the last observed transition, if live. */
  lastEdge?: string;
  results: Readonly<Record<string, WorkflowCaseResult | undefined>>;
  emptyResult: string;
  bindings: Readonly<Record<string, readonly string[]>>;
  actualStatus: string;
  bindingNote: string;
  /** Declared Gherkin policy source for the current prototype version. */
  policy?: { source: string; digest: string };
};
export type WorkflowMachineActions = { select: (id: string) => void };

export type WorkflowHistoryReport = {
  key: string;
  summary: string;
  version: string;
  cases: readonly { id: string; text: string }[];
};

const machineInitial: WorkflowMachineView = {
  selected: 'empty', actual: 'input', live: false, results: {}, emptyResult: '저장된 검수 없음', bindings: {},
  actualStatus: '', bindingNote: '',
};

export function mountWorkflowMachine(host: HTMLElement, config: WorkflowMachineConfig, actions: WorkflowMachineActions) {
  const store = createStore(machineInitial);
  const { cases, edges, states, nodeBox, inputLabels, caseText } = config;
  const stateLabel = (id: string) => states.find(item => item.id === id)?.label ?? id;
  function Machine() {
    const view = useSyncExternalStore(store.subscribe, store.get);
    const edgeButtons = useRef(new Map<string, HTMLButtonElement>());
    const selected = cases.find(item => item.id === view.selected) ?? cases[0]!;
    const choose = (edge: WorkflowEdgeDef, target?: HTMLElement) => {
      const index = edge.cases.indexOf(view.selected);
      actions.select(edge.cases[index < 0 ? 0 : index]!);
      (target ?? edgeButtons.current.get(edge.id))?.focus({ preventScroll: true });
    };
    const onPath = (edge: WorkflowEdgeDef) => edge.cases.includes(selected.id) &&
      selected.path.some((id, index) => id === edge.to && selected.path[index - 1] === edge.from);
    return <>
      <div id="workflow-graph" className="workflow-graph" role="group" aria-label="상태도: 입력 대기, 이름 오류, 신청 완료">
        <svg viewBox="0 0 300 118" aria-hidden="true">
          <defs>
            <marker id="wf-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto">
              <path d="M0 0 L8 4 L0 8 z" fill="context-stroke" />
            </marker>
          </defs>
          {edges.map(edge => <g key={edge.id} className="edge" data-kind={edge.kind} data-selected={String(onPath(edge))}
            data-actual={view.live && view.lastEdge === edge.id ? '' : undefined} onClick={() => choose(edge)}>
            <path d={edge.d} className="hit" /><path d={edge.d} className="route" markerEnd="url(#wf-arrow)" />
          </g>)}
          {states.map(({ id, label }) => {
            const [x, y] = nodeBox[id]!;
            return <g key={id} className="node" data-actual={view.live && id === view.actual ? '' : undefined}>
              <rect x={x} y={y} width={72} height={34} rx={8} />
              <text x={x + 36} y={y + 21} textAnchor="middle">{label}</text>
            </g>;
          })}
        </svg>
        {edges.map(edge => <button key={edge.id} type="button" data-edge={edge.id} aria-pressed={onPath(edge)}
          aria-label={edge.label + ' · ' + stateLabel(edge.from) + '에서 ' + stateLabel(edge.to)}
          ref={node => { if (node) edgeButtons.current.set(edge.id, node); else edgeButtons.current.delete(edge.id); }}
          onClick={event => choose(edge, event.currentTarget)}>{edge.label}</button>)}
      </div>
      <p id="workflow-actual" className="screen-notes" role="status" aria-live="polite">{view.actualStatus}</p>
      <div className="workflow-table-wrap">
        <table id="workflow-case-results" className="workflow-case-results" aria-label="정책 결정표">
          <thead><tr><th scope="col">사례</th><th scope="col">입력·전이</th><th scope="col">기대 화면</th><th scope="col">관찰 결과</th></tr></thead>
          <tbody>{cases.map(item => {
            const result = view.results[item.id];
            const bound = view.bindings[item.id] ?? [];
            return <tr key={item.id} data-case={item.id} data-selected={String(item.id === selected.id)}>
              <th scope="row">
                <button type="button" aria-pressed={item.id === selected.id}
                  onClick={event => { actions.select(item.id); event.currentTarget.focus({ preventScroll: true }); }}>{item.label}</button>
                <small>{bound.length ? '정책 시나리오 · ' + bound.join(', ') : '연결된 정책 시나리오 없음'}</small>
              </th>
              <td>{item.inputs.map(value => inputLabels[value]).join(' → ')}<small>{item.path.map(stateLabel).join(' → ')}</small></td>
              <td>{caseText({ error: item.expected.error, complete: item.expected.complete })}</td>
              <td data-passed={result ? String(result.passed) : undefined}>{result ? result.text : view.emptyResult}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      <p id="workflow-binding-note" className="screen-notes">{view.bindingNote}</p>
      <details id="workflow-gherkin" className="workflow-gherkin" hidden={!view.policy}>
        <summary>현재 버전 Gherkin</summary>
        <pre id="workflow-gherkin-source" tabIndex={0} data-digest={view.policy?.digest}>{view.policy?.source}</pre>
      </details>
    </>;
  }
  flushSync(() => createRoot(host).render(<Machine />));
  return store.set;
}

export function mountWorkflowHistory(host: HTMLElement) {
  const store = createStore({ reports: [] as readonly WorkflowHistoryReport[] });
  function History() {
    const { reports } = useSyncExternalStore(store.subscribe, store.get);
    return <ul id="workflow-review-history-list" className="workflow-review-history">
      {reports.map(report => <li key={report.key}><details>
        <summary>{report.summary}</summary>
        <p className="screen-notes">{report.version}</p>
        <ul>{report.cases.map(item => <li key={item.id}>{item.text}</li>)}</ul>
      </details></li>)}
    </ul>;
  }
  flushSync(() => createRoot(host).render(<History />));
  return (reports: readonly WorkflowHistoryReport[]) => store.set({ reports });
}

type WorkflowDialogView = {
  title: string;
  meta: string;
  status: string;
  loading: boolean;
  register: boolean;
  verify: boolean;
  disabled: boolean;
  resetDisabled: boolean;
};

type WorkflowDialogActions = {
  reset: () => void;
  register: () => void;
  verify: () => void;
};

export function mountWorkflowDialog(dialog: HTMLDialogElement, actions: WorkflowDialogActions) {
  const store = createStore<WorkflowDialogView>({
    title: '', meta: '', status: '', loading: true, register: false, verify: false,
    disabled: true, resetDisabled: true,
  });

  function Dialog() {
    const view = useSyncExternalStore(store.subscribe, store.get);
    return <div className="workflow-dialog-layout">
      <header className="workflow-dialog-header">
        <div>
          <h2 id="workflow-dialog-title">{view.title}</h2>
          <p id="workflow-dialog-meta" className="screen-notes">{view.meta}</p>
        </div>
        <button type="button" id="close-workflow-dialog" className="tool" aria-label="프로토타입 닫기"
          onClick={() => dialog.close()}>닫기</button>
      </header>
      <div className="workflow-dialog-content">
        <iframe id="workflow-prototype-frame" title="동작을 직접 확인하는 프로토타입"
          sandbox="allow-scripts allow-forms" aria-busy={view.loading} />
        <aside className="workflow-verification" aria-labelledby="workflow-verification-title">
          <h3 id="workflow-verification-title">시나리오 검수</h3>
          <p id="workflow-run-status" className="screen-notes" role="status">{view.status}</p>
          <div id="workflow-machine" className="workflow-machine" />
        </aside>
      </div>
      <footer className="workflow-dialog-actions">
        <button type="button" id="reset-workflow-prototype" className="secondary" disabled={view.resetDisabled}
          onClick={actions.reset}>처음부터 실행</button>
        <button type="button" id="register-workflow-prototype" className="primary" hidden={!view.register} disabled={view.disabled}
          onClick={actions.register}>프로토타입 등록</button>
        <button type="button" id="verify-workflow-prototype" className="primary" hidden={!view.verify} disabled={view.disabled}
          onClick={actions.verify}>사례 실행 및 관찰 기록</button>
      </footer>
    </div>;
  }

  flushSync(() => createRoot(dialog).render(<Dialog />));
  return {
    set: store.set,
    frame: dialog.querySelector('iframe')!,
    machine: dialog.querySelector<HTMLElement>('#workflow-machine')!,
    closeButton: dialog.querySelector<HTMLButtonElement>('#close-workflow-dialog')!,
    verifyButton: dialog.querySelector<HTMLButtonElement>('#verify-workflow-prototype')!,
  };
}
