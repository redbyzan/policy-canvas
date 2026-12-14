import { encodeAttachment } from './attachment-encoding.js';
import { attachmentAccept, attachmentBytes, attachmentFormat, attachmentLimit } from './attachment-rules.mjs';
import { dialogueTarget, request, ui } from './canvas-context.js';
import { activity } from './canvas-state.js';

export function createAttachments({ composerCommands, conversationsCommands }) {
  const attachmentDrafts = new Map();
  const attachmentNotices = new Map();
  let attachmentPreview;

  function attachmentChip(entry, frameId) {
    const { name, kind, preview, file, previewId } = entry;
    const item = document.createElement('li');
    item.className = 'attachment-chip';
    const control = document.createElement(file || previewId ? 'button' : 'span');
    control.className = 'attachment-open';
    if (control instanceof HTMLButtonElement) {
      control.type = 'button';
      control.setAttribute('aria-label', name + ' 미리보기');
      control.setAttribute('aria-haspopup', 'dialog');
      const conversationId = conversationsCommands.currentConversation(frameId)?.id;
      control.addEventListener('click', () => void openAttachmentPreview(entry, frameId, control, conversationId));
    }
    const label = document.createElement('span');
    label.textContent = name;
    label.title = name;
    if (preview) {
      const image = document.createElement('img');
      image.src = preview;
      image.alt = '';
      control.append(image);
    } else {
      const icon = document.createElement('i');
      icon.dataset.kind = kind;
      icon.setAttribute('aria-hidden', 'true');
      control.append(icon);
    }
    control.append(label);
    item.append(control);
    return item;
  }

  function renderAttachments(frameId, pending) {
    const key = conversationsCommands.conversationKey(frameId, false);
    const files = pending ? [] : attachmentDrafts.get(key) ?? [];
    const list = ui['attachment-list'];
    if (list.conversationKey !== key || list.files !== files || list.busy !== activity.busy) {
      list.conversationKey = key;
      list.files = files;
      list.busy = activity.busy;
      list.replaceChildren(...files.map(entry => {
        const item = attachmentChip(entry, frameId);
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'attachment-remove';
        remove.textContent = '×';
        remove.setAttribute('aria-label', entry.name + ' 제거');
        remove.disabled = activity.busy;
        remove.addEventListener('click', () => {
          if (entry.preview) URL.revokeObjectURL(entry.preview);
          attachmentDrafts.set(key, files.filter(file => file !== entry));
          attachmentNotices.delete(key);
          composerCommands.renderComposer();
          ui.attach.focus({ preventScroll: true });
        });
        item.append(remove);
        return item;
      }));
    }
    list.hidden = !files.length;
    const notice = attachmentNotices.get(key);
    ui['attachment-notice'].textContent = notice ?? '';
    ui['attachment-notice'].hidden = !notice;
    ui.attach.disabled = activity.busy || !frameId;
  }

  async function openAttachmentPreview(entry, frameId, trigger, conversationId) {
    const dialog = ui['attachment-preview'];
    const image = ui['attachment-preview-image'];
    const document = ui['attachment-preview-document'];
    const note = ui['attachment-preview-note'];
    const status = ui['attachment-preview-status'];
    const controller = new AbortController();
    const session = attachmentPreview = { controller, trigger };
    ui['attachment-preview-name'].textContent = entry.name;
    image.hidden = document.hidden = note.hidden = true;
    status.hidden = false;
    status.textContent = '미리보기를 불러오는 중입니다.';
    dialog.showModal();
    try {
      let result;
      if (entry.file && entry.kind === 'image') {
        result = { kind: 'image', blob: entry.file };
      } else {
        const body = entry.file ? { attachment: await encodeAttachment(entry) } : { frameId, conversationId, previewId: entry.previewId };
        controller.signal.throwIfAborted();
        result = await request('/api/attachment-preview', body, controller.signal);
      }
      controller.signal.throwIfAborted();
      if (result.kind === 'image') {
        const blob = result.blob ?? new Blob([Uint8Array.from(atob(result.data), char => char.charCodeAt(0))], { type: result.mediaType });
        session.url = URL.createObjectURL(blob);
        image.src = session.url;
        image.alt = entry.name;
        await image.decode();
        controller.signal.throwIfAborted();
        image.hidden = false;
      } else {
        document.textContent = result.text;
        document.scrollTop = document.scrollLeft = 0;
        document.hidden = false;
        note.hidden = !result.truncated && !/\.(pdf|docx|xlsx)$/i.test(entry.name);
        note.textContent = result.truncated ? '문서에서 추출한 텍스트 일부를 표시합니다.' : '문서에서 추출한 텍스트입니다.';
      }
      status.hidden = true;
    } catch (error) {
      if (!controller.signal.aborted) status.textContent = entry.kind === 'image'
        ? '이미지 미리보기를 열지 못했습니다.' : error.message;
    }
  }

  function mount() {
    ui['attach-files'].accept = attachmentAccept;

    ui.attach.addEventListener('click', () => ui['attach-files'].click());

    ui['attach-files'].addEventListener('change', () => {
      const picked = [...ui['attach-files'].files];
      ui['attach-files'].value = '';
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
          const { kind } = attachmentFormat(file.name);
          return { file, kind, name: file.name, preview: kind === 'image' ? URL.createObjectURL(file) : '' };
        })]);
      }
      attachmentNotices.set(key, notice);
      composerCommands.renderComposer();
    });

    ui['attachment-preview-close'].addEventListener('click', () => ui['attachment-preview'].close());

    ui['attachment-preview'].addEventListener('close', () => {
      attachmentPreview?.controller.abort();
      if (attachmentPreview?.url) URL.revokeObjectURL(attachmentPreview.url);
      ui['attachment-preview-image'].removeAttribute('src');
      ui['attachment-preview-document'].textContent = '';
      const trigger = attachmentPreview?.trigger;
      (trigger?.isConnected ? trigger : ui.history).focus({ preventScroll: true });
      attachmentPreview = undefined;
    });
  }

  return {
    attachmentChip,
    draftAttachments: key => attachmentDrafts.get(key) ?? [],
    clearAttachmentDraft: key => attachmentDrafts.delete(key),
    clearAttachmentNotice: key => attachmentNotices.delete(key),
    mount,
    renderAttachments,
  };
}
