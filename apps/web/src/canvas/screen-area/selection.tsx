import { useSyncExternalStore } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { createStore } from '../view-store.ts';

export const areaMessageLimit = 3500;

type SelectionView = {
  label: string;
  property: string;
  canEdit: boolean;
  canDirectEdit: boolean;
  canSelectParent: boolean;
  locked: boolean;
  canSend: boolean;
  ready: boolean;
  attachedLabel?: string;
  clearAttached: boolean;
  progress: string;
};
type SelectionActions = {
  submit: (question: boolean) => void;
  updateDraft: () => void;
  close: () => void;
  edit: () => void;
  selectParent: () => void;
  detach: () => void;
};
const initial: SelectionView = {
  label: '', property: '', canEdit: false, canDirectEdit: false, canSelectParent: false,
  locked: false, canSend: false, ready: false, clearAttached: false, progress: '',
};

export function mountAreaSelection(hosts: { composer: HTMLElement; progress: HTMLElement; attached: HTMLElement }, actions: SelectionActions) {
  const store = createStore(initial);

  function Selection() {
    const view = useSyncExternalStore(store.subscribe, store.get);
    return <>
      <form className="canvas-selection" id="canvas-selection" aria-labelledby="canvas-selection-name"
        onSubmit={event => {
          event.preventDefault();
          actions.submit((event.nativeEvent as SubmitEvent).submitter?.id === 'canvas-selection-question');
        }}>
        <div className="canvas-selection-heading">
          <p id="canvas-selection-name">{view.label}</p>
          <button type="button" className="tool canvas-selection-close" id="canvas-selection-clear" aria-label="닫기" onClick={actions.close}>×</button>
        </div>
        <p id="canvas-selection-property" className="screen-notes" hidden={!view.property}>{view.property}</p>
        <textarea id="canvas-message" rows={2} maxLength={areaMessageLimit} aria-label="선택 영역에 대한 AI 요청"
          placeholder={view.canEdit ? '어떻게 바꿀까요?' : '이 영역에 대해 무엇이 궁금한가요?'}
          onInput={actions.updateDraft}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === 'Escape') {
              event.preventDefault();
              actions.close();
            } else if (event.key === 'Enter' && !event.shiftKey && !matchMedia('(pointer: coarse)').matches) {
              event.preventDefault();
              const form = event.currentTarget.form;
              const button = form?.querySelector<HTMLButtonElement>('#canvas-selection-send');
              if (view.canSend && button) form?.requestSubmit(button);
            }
          }} />
        <p id="canvas-selection-hint" className="screen-notes" hidden={view.ready}>{view.ready ? '' : 'AI 모델에 연결하면 요청을 보낼 수 있어요.'}</p>
        <div className="canvas-selection-actions">
          <button type="button" className="tool" id="canvas-selection-edit" aria-controls="area-edit-fields"
            hidden={!view.canDirectEdit} disabled={view.locked} onClick={actions.edit}>직접 수정</button>
          <button type="submit" className="primary" id="canvas-selection-send" disabled={!view.canSend}>
            {view.canEdit ? '시안 만들기' : '보내기'}
          </button>
        </div>
        <div className="canvas-selection-options">
          <button type="button" className="tool" id="canvas-selection-parent" hidden={!view.canSelectParent}
            disabled={view.locked} onClick={actions.selectParent}>한 단계 넓게 선택</button>
          <button type="submit" className="tool" id="canvas-selection-question" hidden={!view.canEdit} disabled={!view.canSend}>AI에게 질문</button>
        </div>
      </form>
      {createPortal(<p className="canvas-area-progress" id="canvas-area-progress" role="status" aria-atomic="true"
        hidden={!view.progress}>{view.progress}</p>, hosts.progress)}
      {createPortal(<div className="ai-area-context" id="ai-area-context" hidden={view.attachedLabel === undefined}>
        <span id="ai-area-name">{view.attachedLabel}</span>
        <button className="tool" type="button" id="ai-area-clear" aria-label="요청에서 선택 영역 제거"
          hidden={!view.clearAttached} onClick={actions.detach}>×</button>
      </div>, hosts.attached)}
    </>;
  }

  flushSync(() => createRoot(hosts.composer).render(<Selection />));
  const form = hosts.composer.querySelector('form')!;
  form.hidden = true;
  return { set: store.set, form, message: form.querySelector('textarea')!, canSend: () => store.get().canSend };
}
