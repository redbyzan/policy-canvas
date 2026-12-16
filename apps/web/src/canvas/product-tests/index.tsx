import { useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { createStore } from '../view-store.ts';
import { EvidenceView, TextView, type ProductTestsViewState } from './view.tsx';
import { noProductTest, type ProductTestReport } from './summary.ts';

export { productTestSummary, noProductTest, productTestLabels } from './summary.ts';

type Options = {
  status: HTMLElement;
  runStatus: HTMLElement;
  evidence: HTMLElement;
  formatTime: (value: string | undefined) => string;
  onRun: (policyIndex: number, scenario: string) => void;
};

/** Mounts React views into the dialog's existing status, run-status and evidence slots. */
export function mountProductTests({ status, runStatus, evidence, formatTime, onRun }: Options) {
  const text = createStore({ text: '' });
  const run = createStore({ text: '' });
  const view = createStore<ProductTestsViewState>({ reports: [], running: false, projectId: '' });
  flushSync(() => {
    createRoot(status).render(<TextView store={text} />);
    createRoot(runStatus).render(<TextView store={run} />);
    createRoot(evidence).render(<EvidenceView store={view} format={value => value ? formatTime(value) : ''} onRun={onRun} />);
  });
  return {
    setStatus: (value: string) => text.set({ text: value }),
    setRunStatus(value: string, error = false) { run.set({ text: value }); runStatus.classList.toggle('error', error); },
    clear() { view.set({ reports: [], running: false }); run.set({ text: '' }); runStatus.classList.remove('error'); },
    show(reports: readonly ProductTestReport[], projectId: string) { view.set({ reports: [...reports], projectId }); },
    setRunning: (running: boolean) => view.set({ running }),
    /** Focus the run button for the scenario inside the given policy section, else the fallback. */
    focusRun(policyIndex: number, scenario: string, fallback: HTMLElement) {
      const buttons = evidence.querySelectorAll<HTMLButtonElement>('button[data-run-scenario]');
      const match = [...buttons].find(button => button.dataset.policyIndex === String(policyIndex) && button.dataset.runScenario === scenario);
      (match ?? fallback).focus();
    },
  };
}

export function mountProductTestOverview(slot: HTMLElement, onOpen: () => void) {
  const store = createStore({ status: noProductTest, available: false });

  function Overview() {
    const { status, available } = useSyncExternalStore(store.subscribe, store.get);
    return <>
      <p id="overview-product-tests" className="screen-notes" role="status">{status}</p>
      <button type="button" id="open-product-tests" className="secondary" aria-haspopup="dialog"
        hidden={!available} onClick={onOpen}>제품 테스트 보기</button>
    </>;
  }

  flushSync(() => createRoot(slot).render(<Overview />));
  return store.set;
}
