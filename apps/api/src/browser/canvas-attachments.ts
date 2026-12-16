import { encodeAttachment } from './attachment-encoding.js';
import { attachmentAccept, attachmentBytes, attachmentFormat, attachmentLimit } from './attachment-rules.mjs';
import { dialogueTarget, request, ui } from './canvas-context.js';
import { activity } from './canvas-state.js';
import type { AttachmentEntry, AttachmentPreview, AttachmentViews } from '@policy-canvas/contracts/canvas';
import { mountAttachmentViews } from './canvas-react/canvas.js';

type Options = {
  composerCommands: { renderComposer: () => void };
  conversationsCommands: { conversationKey: (frameId: string | undefined, pending: boolean) => string };
};

export function createAttachments({ composerCommands, conversationsCommands }: Options) {
  type DraftAttachment = AttachmentEntry & { file: File };
  const attachmentDrafts = new Map<string, DraftAttachment[]>();
  const attachmentNotices = new Map<string, string>();
  let views: AttachmentViews;
  const noDrafts: DraftAttachment[] = [];

  function renderAttachments(frameId: string | undefined, pending: boolean, hidden: boolean) {
    const key = conversationsCommands.conversationKey(frameId, false);
    const files = pending ? noDrafts : attachmentDrafts.get(key) ?? noDrafts;
    ui['attachment-list']!.hidden = hidden || !files.length;
    views.setDrafts({ key, files, busy: activity.busy });
    const notice = attachmentNotices.get(key);
    ui['attachment-notice']!.hidden = hidden || !notice;
    views.setNotice(notice ?? '');
    views.setPicker({ hidden, disabled: activity.busy || !frameId });
  }

  function removeDraft(key: string, entry: AttachmentEntry) {
    if (entry.preview) URL.revokeObjectURL(entry.preview);
    attachmentDrafts.set(key, (attachmentDrafts.get(key) ?? noDrafts).filter(file => file !== entry));
    attachmentNotices.delete(key);
    composerCommands.renderComposer();
    views.focusPicker();
  }

  function openAttachmentPreview(entry: AttachmentEntry, frameId: string | undefined, trigger: HTMLButtonElement, conversationId?: string) {
    void views.openPreview(entry.name, entry.kind, trigger, async signal => {
      if (entry.file && entry.kind === 'image') return { kind: 'image', blob: entry.file };
      const body = entry.file ? { attachment: await encodeAttachment({ file: entry.file, name: entry.name }) } : { frameId, conversationId, previewId: entry.previewId };
      signal.throwIfAborted();
      return request<AttachmentPreview>('/api/attachment-preview', body, signal);
    });
  }

  function pickFiles(picked: File[]) {
    const frameId = dialogueTarget();
    if (!frameId || activity.busy || !picked.length) return;
    const key = conversationsCommands.conversationKey(frameId, false);
    const previous = attachmentDrafts.get(key) ?? [];
    const files = picked.filter(file => !previous.some(({ file: entry }) =>
      entry.name === file.name && entry.size === file.size && entry.lastModified === file.lastModified));
    let notice = '';
    if (previous.length + files.length > attachmentLimit) notice = '파일은 최대 4개까지 첨부해 주세요.';
    else if (previous.reduce((bytes, { file }) => bytes + file.size, 0) + files.reduce((bytes, file) => bytes + file.size, 0) > attachmentBytes) {
      notice = '첨부 파일의 합계는 8MB까지입니다.';
    } else if (files.some(file => !file.size || !attachmentFormat(file.name))) {
      notice = 'PNG, JPG, WebP, PDF, Word, Excel 또는 텍스트 파일을 선택해 주세요.';
    } else {
      attachmentDrafts.set(key, [...previous, ...files.map(file => {
        const kind = attachmentFormat(file.name)?.kind ?? 'document';
        return { file, kind, name: file.name, preview: kind === 'image' ? URL.createObjectURL(file) : '' };
      })]);
    }
    attachmentNotices.set(key, notice);
    composerCommands.renderComposer();
  }

  function mount() {
    views = mountAttachmentViews({
      pickerSlot: ui['attachment-picker-slot']!, list: ui['attachment-list']!, notice: ui['attachment-notice']!,
      dialog: ui['attachment-preview'] as HTMLElement as HTMLDialogElement, accept: attachmentAccept, onPick: pickFiles, onRemove: removeDraft,
      onPreview: (entry, trigger) => openAttachmentPreview(entry, dialogueTarget(), trigger),
      fallbackFocus: () => ui.history!,
    });
  }

  return {
    openAttachmentPreview,
    attachmentDrafts,
    attachmentNotices,
    encodeAttachment,
    mount,
    renderAttachments,
  };
}
