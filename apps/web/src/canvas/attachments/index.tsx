import { useRef, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { createStore } from '../view-store.ts';
import { AttachmentChip, type AttachmentEntry } from './chip.tsx';
import { createPreview } from './preview.tsx';

type DraftListState = {
  key: string;
  files: readonly AttachmentEntry[];
  busy: boolean;
};
type Options = {
  pickerSlot: HTMLElement;
  list: HTMLElement;
  notice: HTMLElement;
  dialog: HTMLDialogElement;
  accept: string;
  onPick: (files: File[]) => void;
  onRemove: (key: string, entry: AttachmentEntry) => void;
  onPreview: (entry: AttachmentEntry, trigger: HTMLButtonElement) => void;
  fallbackFocus: () => HTMLElement;
};

export function mountAttachmentViews({ pickerSlot, list, notice, dialog, accept, onPick, onRemove, onPreview, fallbackFocus }: Options) {
  const preview = createPreview({ dialog, fallbackFocus });
  const drafts = createStore<DraftListState>({ key: '', files: [], busy: false });
  const feedback = createStore({ text: '' });
  const picker = createStore({ disabled: true, hidden: false });
  let button: HTMLButtonElement | null = null;

  function Picker() {
    const { disabled, hidden } = useSyncExternalStore(picker.subscribe, picker.get);
    const input = useRef<HTMLInputElement>(null);
    return <>
      <input type="file" id="attach-files" multiple hidden accept={accept} ref={input}
        onChange={event => {
          const picked = [...(event.currentTarget.files ?? [])];
          event.currentTarget.value = '';
          onPick(picked);
        }} />
      <button type="button" id="attach" className="tool" aria-label="이미지 및 파일 첨부" title="이미지 및 파일 첨부"
        disabled={disabled} hidden={hidden} ref={element => { button = element; }} onClick={() => input.current?.click()} />
    </>;
  }

  function Drafts() {
    const { key, files, busy } = useSyncExternalStore(drafts.subscribe, drafts.get);
    return <>{files.map((entry, index) =>
      <AttachmentChip key={entry.preview || `${key}:${entry.name}:${index}`} entry={entry}
        onOpen={trigger => onPreview(entry, trigger)}>
        <button type="button" className="attachment-remove" aria-label={entry.name + ' 제거'} disabled={busy}
          onClick={() => onRemove(key, entry)}>×</button>
      </AttachmentChip>)}</>;
  }

  function Notice() {
    return <>{useSyncExternalStore(feedback.subscribe, feedback.get).text}</>;
  }

  flushSync(() => {
    createRoot(pickerSlot).render(<Picker />);
    createRoot(list).render(<Drafts />);
    createRoot(notice).render(<Notice />);
    createRoot(dialog).render(<preview.View />);
  });
  return {
    setPicker: picker.set,
    focusPicker: () => button?.focus({ preventScroll: true }),
    setDrafts: drafts.set,
    setNotice: (text: string) => feedback.set({ text }),
    openPreview: preview.open,
  };
}
