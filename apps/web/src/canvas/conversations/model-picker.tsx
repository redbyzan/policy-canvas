import { useSyncExternalStore, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { createStore } from '../view-store.ts';

type Option = { id: string; label: string };
type View = {
  models: readonly Option[];
  model: string;
  label: string;
  effort: string;
  efforts: readonly Option[];
  defaultEffortLabel: string;
  status: string;
  refreshing: boolean;
};

export function mountConversationModelPicker(trigger: HTMLElement, popover: HTMLElement, actions: {
  refresh: () => void;
  select: (model: string) => void;
  effort: (effort: string) => void;
}) {
  const store = createStore<View>({
    models: [], model: '', label: '모델 확인 중', effort: '', efforts: [], defaultEffortLabel: '모델 기본값',
    status: '모델을 확인하고 있습니다.', refreshing: false,
  });

  function Trigger() {
    const { label, model } = useSyncExternalStore(store.subscribe, store.get);
    return <button type="button" id="model" value={model} aria-label={model || label !== '모델 확인 중' ? '모델 선택 · ' + label : '모델 선택'}
      aria-haspopup="dialog" popoverTarget="model-picker"><span id="model-label">{label}</span></button>;
  }

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>) {
    const option = event.currentTarget;
    const list = option.parentElement;
    const next = ({
      ArrowDown: option.nextElementSibling ?? list?.firstElementChild,
      ArrowUp: option.previousElementSibling ?? list?.lastElementChild,
      Home: list?.firstElementChild,
      End: list?.lastElementChild,
    } as Record<string, Element | null | undefined>)[event.key];
    if (!(next instanceof HTMLButtonElement)) return;
    event.preventDefault();
    next.focus();
  }

  function Picker() {
    const view = useSyncExternalStore(store.subscribe, store.get);
    return <>
      <header className="model-picker-header">
        <h2 id="model-picker-title">모델 선택</h2>
        <button type="button" id="refresh" className="tool" aria-label="모델 다시 확인" title="모델 다시 확인"
          disabled={view.refreshing} onClick={actions.refresh}>↻</button>
      </header>
      <p id="model-status" className="screen-notes" role="status" hidden={!view.status}>{view.status}</p>
      <label id="model-effort-setting" className="model-effort-setting" hidden={!view.efforts.length}>
        추론 강도
        <select id="model-effort" value={view.effort} onChange={event => actions.effort(event.currentTarget.value)}>
          <option value="">{view.defaultEffortLabel}</option>
          {view.efforts.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
        </select>
      </label>
      <div id="model-options" className="model-options" role="group" aria-labelledby="model-picker-title">
        {view.models.map(option => <button key={option.id} type="button" value={option.id} aria-pressed={option.id === view.model}
          ref={element => { element?.toggleAttribute('autofocus', option.id === view.model); }}
          onKeyDown={moveFocus} onClick={() => actions.select(option.id)}>{option.label}</button>)}
      </div>
    </>;
  }

  flushSync(() => {
    createRoot(trigger).render(<Trigger />);
    createRoot(popover).render(<Picker />);
  });
  return { set: store.set, get: store.get };
}
