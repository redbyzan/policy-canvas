import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { createStore } from '../view-store.ts';

export type ScreenSummary = {
  notes: string;
  size: string;
  version: string;
  designSystem: string;
  sources: readonly string[];
  designScreens: readonly { id: string; title: string }[];
};
export type PolicySummary = {
  status: string;
  available: boolean;
  summary: string;
  action: string;
};
export type SpecificationRow = readonly [label: string, value: string];
type View = { screen: ScreenSummary; policy: PolicySummary; specifications: readonly SpecificationRow[] };
export type WorkspaceSummaryActions = {
  openPolicy: () => void;
  showScreen: (id: string) => void;
};
export type WorkspaceSummarySlots = {
  /** Existing `p#screen-notes`. */
  notes: HTMLElement;
  /** Existing `div.overview-card.standard-overview`, emptied (suggested id `overview-policy-card`). */
  policy: HTMLElement;
  /** Existing `details#screen-details`, emptied; the native `open` state stays owned by navigation. */
  details: HTMLElement;
};

const empty: View = {
  screen: { notes: '', size: '—', version: '—', designSystem: '—', sources: [], designScreens: [] },
  policy: { status: '', available: false, summary: '', action: '정책 보기' },
  specifications: [],
};

export function mountWorkspaceSummary(slots: WorkspaceSummarySlots, actions: WorkspaceSummaryActions) {
  const store = createStore<View>(empty);
  const useSummary = () => useSyncExternalStore(store.subscribe, store.get);

  function Notes() {
    return <>{useSummary().screen.notes}</>;
  }

  function Policy() {
    const { policy } = useSummary();
    return <>
      <div className="overview-card-heading">
        <h2>정책</h2>
        <span id="overview-policy-status" data-available={policy.available ? '' : undefined}>{policy.status}</span>
      </div>
      <p id="overview-policy-summary" className="screen-notes">{policy.summary}</p>
      <button type="button" id="open-policy" className="primary" onClick={actions.openPolicy}>{policy.action}</button>
    </>;
  }

  function Details() {
    const { screen, specifications } = useSummary();
    return <>
      <summary>화면 정보</summary>
      <dl className="specs">
        <div><dt>화면 크기</dt><dd id="screen-size">{screen.size}</dd></div>
        <div><dt>제품 버전</dt><dd id="screen-version">{screen.version}</dd></div>
        <div><dt>디자인 시스템</dt><dd id="screen-design-system">{screen.designSystem}</dd></div>
      </dl>
      <div className="section" id="screen-sources" hidden={!screen.sources.length}>
        <h2>화면 출처</h2>
        <ul id="screen-source-paths">
          {screen.sources.map((path, index) => <li key={index + path}>{path}</li>)}
        </ul>
      </div>
      <div className="section" id="components" hidden={!specifications.length}>
        <h2>디자인 시스템</h2>
        <dl className="specs" id="spec-components">
          {specifications.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
      </div>
      <div className="section" id="design-links" hidden={!screen.designScreens.length}>
        <h2>연결된 디자인 화면</h2>
        <div className="linked-policies" id="design-link-list">
          {screen.designScreens.map(design => <button key={design.id} type="button"
            onClick={() => actions.showScreen(design.id)}>{design.title}</button>)}
        </div>
      </div>
    </>;
  }

  flushSync(() => {
    createRoot(slots.notes).render(<Notes />);
    createRoot(slots.policy).render(<Policy />);
    createRoot(slots.details).render(<Details />);
  });

  return {
    setScreen(screen: ScreenSummary) { store.set({ screen }); },
    setPolicy(policy: PolicySummary) { store.set({ policy }); },
    setSpecifications(specifications: readonly SpecificationRow[]) { store.set({ specifications }); },
  };
}
export type WorkspaceSummary = ReturnType<typeof mountWorkspaceSummary>;
