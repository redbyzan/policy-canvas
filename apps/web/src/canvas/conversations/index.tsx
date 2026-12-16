import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { createElement, type MouseEvent, type ReactNode } from 'react';
import { Transcript, type TranscriptProps } from './transcript.tsx';

export type { TranscriptMessage, TranscriptProps, TranscriptSource, TranscriptCopy, WebEvidenceData } from './transcript.tsx';

export type ConversationListItem = {
  id: string;
  title: string;
  detail: string;
  active: boolean;
  disabled: boolean;
  onSelect: () => void;
};

/** Popover list: one button per conversation, keyed by conversation id so focus survives re-renders. */
function ConversationList({ items }: { items: readonly ConversationListItem[] }) {
  return <>{items.map(item =>
    <button key={item.id} type="button" disabled={item.disabled} data-conversation-id={item.id}
      aria-current={item.active ? 'true' : 'false'} onClick={item.onSelect}>
      <strong>{item.title}</strong>
      <small>{item.detail}</small>
    </button>)}</>;
}

export type ConversationLibraryRow = {
  id: string;
  href: string;
  title: string;
  /** Present only when `updatedAt` parses; `label` is the tooltip. */
  time?: { iso: string; text: string; label: string };
  current: boolean;
  /** Receives the click so the controller can honour modifier keys and button. */
  onOpen: (event: MouseEvent<HTMLAnchorElement>) => void;
};

/** Persistent library rows. Keyed by id: the focused link keeps focus across filter and refresh. */
function ConversationLibrary({ rows }: { rows: readonly ConversationLibraryRow[] }) {
  return <>{rows.map(row =>
    <li key={row.id}>
      <a href={row.href} data-conversation-id={row.id} aria-current={row.current ? 'page' : undefined} onClick={row.onOpen}>
        <div className="conversation-row-heading">
          <strong>{row.title}</strong>
          {row.time ? <time dateTime={row.time.iso} title={row.time.label}>{row.time.text}</time> : null}
        </div>
      </a>
    </li>)}</>;
}

export type ConversationViewSlots = {
  list?: HTMLElement;
  library?: HTMLElement;
  transcript?: HTMLElement;
};

function surface<P>(slot: HTMLElement | undefined, view: (props: P) => ReactNode) {
  let root: Root | undefined;
  return (props: P) => {
    if (!slot) return;
    root ??= createRoot(slot);
    const current = root;
    // Synchronous: callers read the DOM (scroll capture, focus) in the same tick.
    flushSync(() => current.render(view(props)));
  };
}

/**
 * Mounts React into the existing #conversation-list-items, #conversation-library-items and #transcript.
 * Controllers keep all state and routing; each render call receives a full typed view model and commits synchronously.
 */
export function mountConversationViews(slots: ConversationViewSlots) {
  return {
    renderList: surface<readonly ConversationListItem[]>(slots.list, items => createElement(ConversationList, { items })),
    renderLibrary: surface<readonly ConversationLibraryRow[]>(slots.library, rows => createElement(ConversationLibrary, { rows })),
    renderTranscript: surface<TranscriptProps>(slots.transcript, props => createElement(Transcript, props)),
  };
}
export type ConversationViews = ReturnType<typeof mountConversationViews>;
