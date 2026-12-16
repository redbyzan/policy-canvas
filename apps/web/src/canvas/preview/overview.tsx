import { useSyncExternalStore } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { createStore } from '../view-store.ts';

type OverviewHosts = { design: HTMLElement; prototype: HTMLElement; policy: HTMLElement };
type PreviewOverview = {
  choices: readonly { revision: string; label: string }[];
  revision: string;
  designStatus: string;
  designDescription: string;
  hasDesign: boolean;
  designOpen: boolean;
  showingPausedDraft: boolean;
  busy: boolean;
  available: boolean;
  prototypeSummary: string;
  registered: boolean;
};
type OverviewActions = {
  selectDesign: (revision: string) => void;
  openDesign: (revision: string) => void;
  closeDesign: () => void;
  editDesign: (revision: string) => void;
  openPrototype: (focusRegistered: boolean) => void;
};
const initial: PreviewOverview = {
  choices: [], revision: '', designStatus: '', designDescription: '', hasDesign: false,
  designOpen: false, showingPausedDraft: false, busy: false,
  available: false, prototypeSummary: '', registered: false,
};

export function mountPreviewOverview(hosts: OverviewHosts, actions: OverviewActions) {
  const store = createStore(initial);
  function Overview() {
    const view = useSyncExternalStore(store.subscribe, store.get);
    return <>
      <div className="overview-card-heading"><h2>편집 시안</h2>
        <span id="design-preview-status" data-available={view.hasDesign ? '' : undefined}>{view.designStatus}</span>
      </div>
      <select id="design-preview-area" aria-label="시안을 볼 영역" value={view.revision} hidden={view.choices.length < 2}
        onChange={event => actions.selectDesign(event.currentTarget.value)}>
        {view.choices.map(choice => <option key={choice.revision} value={choice.revision}>{choice.label}</option>)}
      </select>
      <p id="design-preview-description" className="screen-notes" hidden={!view.hasDesign}>{view.designDescription}</p>
      <div id="design-preview-actions" className="policy-actions" hidden={!view.hasDesign}>
        <button type="button" id="view-design" className="secondary" hidden={view.designOpen || view.showingPausedDraft} disabled={view.busy}
          onClick={() => actions.openDesign(view.revision)}>시안 미리보기</button>
        <button type="button" id="close-design" className="secondary" hidden={!view.designOpen} onClick={actions.closeDesign}>시안 닫기</button>
        <button type="button" id="edit-design-preview" className="tool" disabled={view.busy}
          onClick={() => actions.editDesign(view.revision)}>원본 비교 및 적용</button>
      </div>
      {createPortal(<>
        <div className="overview-card-heading"><h2>실행 프로토타입</h2>
          <span id="overview-prototype-status" data-available={view.available ? '' : undefined}>{view.available ? '확인 가능' : '미등록'}</span>
        </div>
        <p id="overview-prototype-summary" className="screen-notes" hidden={!view.available}>{view.prototypeSummary}</p>
        <button type="button" id="open-prototype" className="secondary" hidden={!view.available}
          onClick={() => actions.openPrototype(false)}>실행 프로토타입 보기</button>
      </>, hosts.prototype)}
      {createPortal(<div id="policy-prototype" className="section" hidden={!view.registered}>
        <button type="button" id="policy-open-prototype" className="secondary" onClick={() => actions.openPrototype(true)}>실행 프로토타입 보기</button>
      </div>, hosts.policy)}
    </>;
  }
  const root = createRoot(hosts.design);
  flushSync(() => root.render(<Overview />));
  return store.set;
}
