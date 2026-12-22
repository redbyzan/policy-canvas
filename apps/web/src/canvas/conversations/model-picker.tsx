import { useSyncExternalStore, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { createStore } from '../view-store.ts';

import type { ModelPickerActions, ModelPickerView } from '../../../../../lib/canvas-composer.mjs';

export function mountConversationModelPicker(trigger: HTMLElement, popover: HTMLElement, actions: ModelPickerActions) {
  const store = createStore<ModelPickerView>({
    models: [], model: '', label: '모델 확인 중', effort: '', efforts: [], defaultEffortLabel: '모델 기본값',
    status: '모델을 확인하고 있습니다.', refreshing: false,
  });

  function Trigger() {
    const { label, model } = useSyncExternalStore(store.subscribe, store.get);
    return <button type="button" id="model" value={model} aria-label={label === '모델 선택' || label === '모델 확인 중' ? '모델 선택' : '모델 선택 · ' + label}
      aria-haspopup="dialog" popoverTarget="model-picker"><span id="model-label">{label}</span></button>;
  }

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>) {
    const option = event.currentTarget;
    const buttons = Array.from(option.closest('#model-options')?.querySelectorAll('button') ?? []);
    const index = buttons.indexOf(option);
    const next = ({
      ArrowDown: buttons[(index + 1) % buttons.length],
      ArrowUp: buttons[(index - 1 + buttons.length) % buttons.length],
      Home: buttons[0],
      End: buttons.at(-1),
    } as Record<string, HTMLButtonElement | undefined>)[event.key];
    if (!(next instanceof HTMLButtonElement)) return;
    event.preventDefault();
    next.focus();
  }

  function Picker() {
    const view = useSyncExternalStore(store.subscribe, store.get);
    const modelButton = (option: ModelPickerView['models'][number]) => <button
      key={option.id} type="button" value={option.id} aria-pressed={option.id === view.model}
      ref={element => { element?.toggleAttribute('autofocus', option.id === view.model); }}
      onKeyDown={moveFocus} onClick={() => actions.select(option.id)}>{option.label}</button>;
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
        {view.providers ? view.providers.map(provider => <section key={provider.id} className="model-provider"
          aria-labelledby={'model-provider-' + provider.id}>
          <h3 id={'model-provider-' + provider.id}>{provider.label}</h3>
          {provider.status && <p className="screen-notes">{provider.status}</p>}
          {view.models.filter(option => option.provider === provider.id).map(modelButton)}
        </section>) : view.models.map(modelButton)}
      </div>
    </>;
  }

  flushSync(() => {
    createRoot(trigger).render(<Trigger />);
    createRoot(popover).render(<Picker />);
  });
  return { set: store.set, get: store.get };
}
