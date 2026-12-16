import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { createStore } from './view-store.ts';

const tabs = { screen: '화면', policy: '정책', prototype: '실행 프로토타입', ai: 'AI 대화' };
type Tab = keyof typeof tabs;
type View = {
  zoom: string;
  screensOpen: boolean;
  screensDisabled: boolean;
  fitDisabled: boolean;
  canvasViewDisabled: boolean;
  screenTabLabel: string;
  reviewOpen: boolean;
  reviewDisabled: boolean;
  chatOpen: boolean;
  chatDisabled: boolean;
  chatLabel: string;
  chatTabLabel: string;
  closeLabel: string;
  tab: Tab;
};
type Actions = {
  screens: () => void;
  zoom: (increment: -1 | 1) => void;
  arrange: () => void;
  fit: (target: 'all' | 'selected') => void;
  chat: () => void;
  review: () => void;
  close: () => void;
  tab: (tab: Tab) => void;
};

export function mountCanvasNavigation(slots: { view: HTMLElement; arrange: HTMLElement; work: HTMLElement; close: HTMLElement; tabs: HTMLElement }, actions: Actions) {
  const store = createStore<View>({
    zoom: '—', screensOpen: false, screensDisabled: false, fitDisabled: false, canvasViewDisabled: false, screenTabLabel: tabs.screen,
    reviewOpen: false, reviewDisabled: true, chatOpen: false, chatDisabled: true,
    chatLabel: tabs.ai, chatTabLabel: tabs.ai, closeLabel: '화면 검토 닫기', tab: 'screen',
  });
  const useView = () => useSyncExternalStore(store.subscribe, store.get);
  const buttons: { screens?: HTMLButtonElement; chat?: HTMLButtonElement; review?: HTMLButtonElement } = {};

  function CanvasView() {
    const { zoom, screensOpen, screensDisabled, canvasViewDisabled } = useView();
    return <>
      <button id="screens-toggle" type="button" className="tool" aria-expanded={screensOpen} disabled={screensDisabled}
        ref={element => { buttons.screens = element ?? undefined; }} onClick={actions.screens}>화면 목록</button>
      <span className="toolbar-sep" aria-hidden="true" />
      <div className="zoom" role="group" aria-label="캔버스 배율">
        <button id="zoom-out" type="button" className="tool" aria-label="축소" disabled={canvasViewDisabled} onClick={() => actions.zoom(-1)}>−</button>
        <output id="zoom" aria-label="캔버스 배율">{zoom}</output>
        <button id="zoom-in" type="button" className="tool" aria-label="확대" disabled={canvasViewDisabled} onClick={() => actions.zoom(1)}>+</button>
      </div>
    </>;
  }

  function Arrange() {
    const { fitDisabled, canvasViewDisabled } = useView();
    return <>
      <button id="auto-arrange" type="button" className="tool" onClick={actions.arrange}
        title="연결 정보에 따라 화면과 자료를 정렬합니다. 위치만 이 브라우저에 저장됩니다.">자동 정렬</button>
      <div className="fit">
        <button id="fit-menu-toggle" type="button" className="tool top-menu-toggle" popoverTarget="fit-menu" disabled={canvasViewDisabled}>
          화면 맞춤<span className="top-menu-caret" aria-hidden="true" />
        </button>
        <div className="top-menu-panel fit-menu" id="fit-menu" popover="auto" aria-label="화면 맞춤">
          <button id="fit-all" type="button" className="top-menu-item" onClick={() => actions.fit('all')}>
            <strong>전체 맞춤</strong><small>모든 화면이 보이도록 맞춤</small>
          </button>
          <button id="fit-screen" type="button" className="top-menu-item" disabled={fitDisabled} onClick={() => actions.fit('selected')}>
            <strong>선택 맞춤</strong><small>선택한 화면에 맞춤</small>
          </button>
        </div>
      </div>
    </>;
  }

  function Work() {
    const view = useView();
    return <>
      <button id="ai-toggle" type="button" className="tool toolbar-ai" aria-controls="panel-ai" aria-expanded={view.chatOpen}
        disabled={view.chatDisabled} ref={element => { buttons.chat = element ?? undefined; }} onClick={actions.chat}>{view.chatLabel}</button>
      <button id="properties-toggle" type="button" className="primary" aria-controls="inspector" aria-expanded={view.reviewOpen}
        disabled={view.reviewDisabled} ref={element => { buttons.review = element ?? undefined; }} onClick={actions.review}>화면 검토</button>
    </>;
  }

  function Close() {
    const { closeLabel } = useView();
    return <button type="button" className="tool" id="properties-close" aria-label={closeLabel} title={closeLabel}
      onClick={actions.close}><span>닫기</span></button>;
  }

  function Tabs() {
    const view = useView();
    const labels = { ...tabs, ai: view.chatTabLabel, screen: view.screenTabLabel };
    return (Object.keys(tabs) as Tab[]).map(tab =>
      <button key={tab} type="button" id={'tab-' + tab} aria-controls={'panel-' + tab} aria-pressed={view.tab === tab}
        hidden={tab === 'ai' && view.tab !== 'ai'} onClick={() => actions.tab(tab)}>{labels[tab]}</button>);
  }

  flushSync(() => {
    createRoot(slots.view).render(<CanvasView />);
    createRoot(slots.arrange).render(<Arrange />);
    createRoot(slots.work).render(<Work />);
    createRoot(slots.close).render(<Close />);
    createRoot(slots.tabs).render(<Tabs />);
  });
  return {
    set: store.set,
    isChatOpen: () => store.get().chatOpen,
    focus: (button: keyof typeof buttons) => buttons[button]?.focus({ preventScroll: true }),
  };
}
