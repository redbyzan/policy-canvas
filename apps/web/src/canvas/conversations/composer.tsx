import { useEffect, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { createStore } from '../view-store.ts';

type ComposerView = {
  placeholder: string;
  suggestion: string;
  hint: string;
  action: string;
  disabled: boolean;
  pending: boolean;
};
type Actions = {
  input: () => void;
  composition: (composing: boolean) => void;
  beforeInput: (event: InputEvent) => void;
  keyDown: (event: KeyboardEvent) => void;
  stop: () => void;
};

export function mountConversationComposer(input: HTMLElement, submit: HTMLElement, placeholder: string, actions: Actions) {
  const store = createStore<ComposerView>({ placeholder, suggestion: '', hint: '', action: '보내기', disabled: true, pending: false });
  let message: HTMLTextAreaElement | null = null;
  let send: HTMLButtonElement | null = null;

  function Editor() {
    const view = useSyncExternalStore(store.subscribe, store.get);
    const ending = view.suggestion.lastIndexOf(' ') + 1;
    useEffect(() => {
      // A native InputEvent also covers a virtual keyboard's Space key without a keydown.
      const editor = message;
      editor?.addEventListener('beforeinput', actions.beforeInput);
      return () => editor?.removeEventListener('beforeinput', actions.beforeInput);
    }, []);
    return <>
      <textarea id="message" maxLength={3500} rows={2} placeholder={view.placeholder}
        aria-describedby={view.suggestion ? 'suggestion-hint' : undefined}
        ref={element => { message = element; }} onInput={actions.input}
        onCompositionStart={() => actions.composition(true)} onCompositionEnd={() => actions.composition(false)}
        onBlur={() => actions.composition(false)} onKeyDown={event => actions.keyDown(event.nativeEvent)} />
      <p id="composer-suggestion" className="composer-suggestion" hidden={!view.suggestion}>
        <span id="suggestion-text" aria-hidden="true">{view.suggestion.slice(0, ending)}</span><span className="suggestion-ending">
          <span id="suggestion-last-word" aria-hidden="true">{view.suggestion.slice(ending)}</span>{' '}
          <span id="suggestion-hint" className="suggestion-hint">{view.hint}</span>
        </span>
      </p>
    </>;
  }

  function Submit() {
    const { pending, disabled, action } = useSyncExternalStore(store.subscribe, store.get);
    return <button type={pending ? 'button' : 'submit'} id="talk-send" className="primary"
      aria-label={action} title={action} disabled={disabled} data-stop={pending ? '' : undefined}
      ref={element => { send = element; }} onClick={actions.stop} />;
  }

  flushSync(() => {
    createRoot(input).render(<Editor />);
    createRoot(submit).render(<Submit />);
  });
  if (!message || !send) throw new Error('대화 입력을 연결하지 못했습니다.');
  return { message: message as HTMLTextAreaElement, send: send as HTMLButtonElement, set: store.set };
}
