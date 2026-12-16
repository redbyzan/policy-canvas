import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AttachmentChip, type AttachmentEntry } from '../attachments/chip.tsx';

/** Leaf slot for the separate web-evidence domain: `build` returns safe DOM nodes it owns. */
export type WebEvidenceLeaf = { token: object; build: () => Node[] };
export type TranscriptSource = { text: string; web?: WebEvidenceLeaf };

export type TranscriptMessage = {
  role: string;
  /** Stable within a conversation: history index, or 'feedback' / 'pending'. */
  key: string;
  pending: boolean;
  feedback?: string;
  text?: string;
  attachments?: readonly AttachmentEntry[];
  sources?: readonly TranscriptSource[];
  time?: { iso: string; text: string };
  copyable: boolean;
  /** Presence shows the button. */
  onOpenPolicy?: () => void;
  onDraft?: () => void;
};

export type TranscriptCopy = {
  copy: (text: string, trigger: HTMLButtonElement) => Promise<void>;
  setStatus: (text: string) => void;
  fail: () => void;
};

export type TranscriptProps = {
  /** Identity scope: changing it remounts every message. */
  conversationKey: string;
  messages: readonly TranscriptMessage[];
  intro?: string;
  copy: TranscriptCopy;
  openAttachment: (entry: AttachmentEntry, trigger: HTMLButtonElement) => void;
};

function WebEvidence({ leaf }: { leaf: WebEvidenceLeaf }) {
  const ref = useRef<HTMLLIElement>(null);
  const build = useRef(leaf.build);
  build.current = leaf.build;
  useLayoutEffect(() => { ref.current?.replaceChildren(...build.current()); }, [leaf.token]);
  return <li ref={ref} className="web-source" />;
}

function CopyButton({ text, copy }: { text: string; copy: TranscriptCopy }) {
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const click = async () => {
    const button = ref.current;
    if (!button) return;
    try {
      await copy.copy(text, button);
      if (!button.isConnected) return;
      setCopied(true);
      copy.setStatus('메시지를 복사했습니다.');
      clearTimeout(timer.current);
      timer.current = setTimeout(() => { setCopied(false); copy.setStatus(''); }, 2000);
    } catch { copy.fail(); }
  };
  return <button ref={ref} type="button" className="message-copy" aria-label="메시지 복사" title="메시지 복사"
    data-copied={copied ? '' : undefined} onClick={() => void click()} />;
}

function Message({ item, props }: { item: TranscriptMessage; props: TranscriptProps }) {
  const { role } = item;
  const hasActions = (item.copyable && item.text) || item.time;
  return <article data-role={role} data-pending={item.pending ? '' : undefined}
    aria-label={role === 'user' ? '보낸 메시지' : undefined}>
    <div className="message-body">
      {role !== 'assistant' && item.feedback ? <b>{item.feedback}</b> : null}
      {item.attachments?.length ?
        <ul className="attachment-list sent-attachments" aria-label="보낸 첨부 파일">
          {item.attachments.map((entry, index) =>
            <AttachmentChip key={index} entry={entry} onOpen={trigger => props.openAttachment(entry, trigger)} />)}
        </ul> : null}
      {item.text ? <p>{item.text}</p> : null}
      {role === 'assistant' && item.sources?.length ? <>
        <small className="message-sources-heading">답변 근거</small>
        <ul className="message-sources" aria-label="답변에 사용한 근거">
          {item.sources.map((source, index) => source.web ?
            <WebEvidence key={index} leaf={source.web} /> : <li key={index}>{source.text}</li>)}
        </ul>
      </> : null}
      {role === 'assistant' && item.onOpenPolicy ?
        <button type="button" className="secondary policy-request-link" onClick={item.onOpenPolicy}>동작 정책 열기</button> : null}
      {role === 'assistant' && item.onDraft ?
        <button type="button" className="secondary policy-request-link" onClick={item.onDraft}>정책 초안 작성</button> : null}
    </div>
    {hasActions ? <footer className="message-actions">
      {item.copyable && item.text ? <CopyButton text={item.text} copy={props.copy} /> : null}
      {item.time ? <time dateTime={item.time.iso}>{item.time.text}</time> : null}
    </footer> : null}
  </article>;
}

export function Transcript(props: TranscriptProps) {
  return <Fragment key={props.conversationKey}>
    {props.messages.length ?
      props.messages.map(item => <Message key={item.key} item={item} props={props} />) :
      props.intro ? <p className="intro">{props.intro}</p> : null}
  </Fragment>;
}
