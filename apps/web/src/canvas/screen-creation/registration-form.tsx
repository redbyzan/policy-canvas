import { useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { createStore } from '../view-store.ts';

const maxSections = 6;
type Section = { title: string; content: string };
type Registration = { title: string; summary: string; sections: Section[]; policyDraftId?: string };
type View = {
  enabled: boolean;
  design: string;
  policies: readonly { id: string; title: string }[];
  selectedPolicy: string;
  aiAvailable: boolean;
  aiDisabled: boolean;
  busy: boolean;
  error: string;
  formVersion: number;
};

export function mountScreenRegistration(dialog: HTMLDialogElement, actions: {
  close: () => void;
  createWithAi: () => void;
  save: (registration: Registration) => void;
}, settingsHref: string) {
  const store = createStore<View>({ enabled: false, design: '', policies: [], selectedPolicy: '',
    aiAvailable: false, aiDisabled: true, busy: false, error: '', formVersion: 0 });

  function Form({ state }: { state: View }) {
    const [keys, setKeys] = useState([0]);
    const next = useRef(1);
    const sectionRefs = useRef(new Map<number, HTMLInputElement>());
    function add() {
      if (keys.length >= maxSections) return;
      const key = next.current++;
      flushSync(() => setKeys([...keys, key]));
      sectionRefs.current.get(key)?.focus();
    }

    function remove(index: number) {
      if (keys.length < 2) return;
      const nextKey = keys[index + 1] ?? keys[index - 1];
      flushSync(() => setKeys(keys.filter((_, position) => position !== index)));
      sectionRefs.current.get(nextKey)?.focus();
    }

    function submit(event: FormEvent<HTMLFormElement>) {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const titles = data.getAll('section-title');
      const contents = data.getAll('section-content');
      actions.save({
        title: String(data.get('title') ?? ''), summary: String(data.get('summary') ?? ''),
        sections: titles.map((title, index) => ({ title: String(title), content: String(contents[index] ?? '') })),
        policyDraftId: String(data.get('policy') ?? '') || undefined,
      });
    }

    return <form id="create-canvas-screen" className="canvas-create-form" hidden={!state.enabled} onSubmit={submit}>
      <div className="canvas-create-fields">
        <p className="screen-notes" id="screen-creation-design">{state.design}</p>
        <label className="canvas-create-field">화면 이름
          <input name="title" required maxLength={90} ref={element => { element?.setAttribute('autofocus', ''); }} />
        </label>
        <label className="canvas-create-field">화면 설명<textarea name="summary" rows={2} required maxLength={220} /></label>
        <div id="screen-creation-sections" className="screen-creation-sections">
          {keys.map((key, index) => <fieldset key={key} className="screen-creation-section">
            <legend>{'섹션 ' + (index + 1)}</legend>
            <label className="canvas-create-field">섹션 제목
              <input name="section-title" required maxLength={90}
                ref={input => { if (input) sectionRefs.current.set(key, input); else sectionRefs.current.delete(key); }} />
            </label>
            <label className="canvas-create-field">섹션 내용<textarea name="section-content" rows={2} required maxLength={220} /></label>
            <button type="button" className="tool remove-screen-creation-section" hidden={keys.length === 1}
              onClick={() => remove(index)}>섹션 삭제</button>
          </fieldset>)}
        </div>
        <button type="button" id="add-screen-creation-section" className="secondary" disabled={keys.length >= maxSections} onClick={add}>섹션 추가</button>
        <label className="canvas-create-field" id="screen-creation-policy-label" hidden={!state.policies.length}>
          연결할 정책 (선택)
          <select id="screen-creation-policy" name="policy" defaultValue={state.selectedPolicy}>
            <option value="">연결하지 않음</option>
            {state.policies.map(policy => <option value={policy.id} key={policy.id}>{policy.title}</option>)}
          </select>
        </label>
        <p id="screen-creation-error" className="screen-notes canvas-create-error" role="alert" hidden={!state.error}>{state.error}</p>
      </div>
      <footer className="canvas-create-footer">
        <button type="button" id="create-screen-with-ai" className="secondary" hidden={!state.aiAvailable}
          disabled={state.aiDisabled || state.busy} onClick={actions.createWithAi}>AI와 만들기</button>
        <button type="submit" id="save-new-canvas-screen" className="primary" disabled={state.busy}>화면 등록</button>
      </footer>
    </form>;
  }

  function RegistrationDialog() {
    const view = useSyncExternalStore(store.subscribe, store.get);
    return <>
      <header>
        <h2 id="new-canvas-screen-title">새 화면 등록</h2>
        <button type="button" className="tool" id="close-new-canvas-screen" disabled={view.busy} onClick={actions.close}>닫기</button>
      </header>
      <div className="canvas-create-unavailable" id="screen-creation-unavailable" hidden={view.enabled}>
        <p>화면을 만들려면 화면 제작을 지원하는 디자인 시스템을 연결해 주세요.</p>
        <a id="screen-creation-settings" href={settingsHref}>프로젝트 설정 열기</a>
      </div>
      <Form key={view.formVersion} state={view} />
    </>;
  }

  flushSync(() => createRoot(dialog).render(<RegistrationDialog />));
  return {
    set: store.set,
    reset: (patch: Partial<View>) => store.set({ ...patch, formVersion: store.get().formVersion + 1, error: '', busy: false }),
  };
}
