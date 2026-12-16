import type { ReactNode } from 'react';
import type { AttachmentEntry } from '@policy-canvas/contracts/canvas';
export type { AttachmentEntry } from '@policy-canvas/contracts/canvas';

/** One attachment chip. Previewable entries (draft file or previewId) render a button when `onOpen` is given. */
export function AttachmentChip({ entry, onOpen, children }: {
  entry: AttachmentEntry;
  onOpen?: (trigger: HTMLButtonElement) => void;
  /** Extra controls rendered after the chip body inside the same item (e.g. remove). */
  children?: ReactNode;
}) {
  const { name, kind, preview } = entry;
  const body = <>
    {preview ? <img src={preview} alt="" /> : <i data-kind={kind} aria-hidden="true" />}
    <span title={name}>{name}</span>
  </>;
  return <li className="attachment-chip">
    {onOpen && (entry.file || entry.previewId)
      ? <button type="button" className="attachment-open" aria-label={`${name} 미리보기`} aria-haspopup="dialog"
        onClick={event => onOpen(event.currentTarget)}>{body}</button>
      : <span className="attachment-open">{body}</span>}
    {children}
  </li>;
}
