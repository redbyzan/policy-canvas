import { useSyncExternalStore } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { createStore } from '../view-store.ts';

type AreaMode = 'manual' | 'ai';
type EditHistoryAction = 'undo' | 'redo';
type AreaToolbarView = {
  visible: boolean;
  manual: boolean;
  hasParent: boolean;
  parentDisabled: boolean;
  undoDisabled: boolean;
  redoDisabled: boolean;
};
type AreaToolbarActions = {
  setMode: (mode: AreaMode) => void;
  selectParent: () => void;
  history: (action: EditHistoryAction) => void;
};
const initial: AreaToolbarView = {
  visible: false, manual: true, hasParent: false, parentDisabled: true, undoDisabled: true, redoDisabled: true,
};

export function mountAreaToolbar(hosts: { modes: HTMLElement; history: HTMLElement }, actions: AreaToolbarActions) {
  const store = createStore(initial);
  function Toolbar() {
    const view = useSyncExternalStore(store.subscribe, store.get);
    return <>
      <div id="area-edit-modes" className="area-edit-modes" role="group" aria-label="화면 수정 방법" hidden={!view.visible}>
        <button type="button" id="area-edit-manual" aria-pressed={view.manual} aria-controls="area-edit-fields"
          onClick={() => actions.setMode('manual')}>직접 수정</button>
        <button type="button" id="area-edit-ai" aria-pressed={!view.manual} aria-controls="message"
          onClick={() => actions.setMode('ai')}>AI로 수정</button>
      </div>
      {createPortal(<>
        <div id="area-edit-history" role="group" aria-label="화면 수정 기록" hidden={!view.visible}>
          <button type="button" id="area-edit-undo" className="tool" aria-label="실행 취소" title="실행 취소" disabled={view.undoDisabled}
            onClick={() => actions.history('undo')}>↶</button>
          <button type="button" id="area-edit-redo" className="tool" aria-label="다시 실행" title="다시 실행" disabled={view.redoDisabled}
            onClick={() => actions.history('redo')}>↷</button>
        </div>
        <button type="button" id="area-edit-parent" className="tool" title="이 요소를 감싸는 영역 선택" hidden={!view.hasParent}
          disabled={view.parentDisabled} onClick={actions.selectParent}>↰ 상위 영역</button>
      </>, hosts.history)}
    </>;
  }
  flushSync(() => createRoot(hosts.modes).render(<Toolbar />));
  const manual = hosts.modes.querySelector<HTMLButtonElement>('#area-edit-manual')!;
  return { set: store.set, focusManual: () => manual.focus({ preventScroll: true }) };
}
