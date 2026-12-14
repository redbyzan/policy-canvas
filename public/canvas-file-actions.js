import { attachmentBytes, attachmentLimit, canvasFileAccept, canvasFileFormat } from './attachment-rules.mjs';
import { board, boardAction, notice, request, ui } from './canvas-context.js';
import { setupCanvasFiles } from './canvas-files.js';
import { activity, workspaceState } from './canvas-state.js';

export function createFiles({ conversationsCommands, shellCommands }) {
  let canvasFiles;
  function startCanvasFileDraft(id, purpose) {
    canvasFiles.startDraft(id, purpose);
  }

  const boardMessages = {
    'board:files-dropped'(item) { canvasFiles.upload(item); },
    'board:draft-from-file'(item) { startCanvasFileDraft(item.id, item.purpose); },
  };

  function mount() {
    canvasFiles = setupCanvasFiles({
      picker: ui['canvas-file-picker'], uploadButton: ui['canvas-file-upload'], emptyState: ui['frame-empty'], board,
      rules: { accept: canvasFileAccept, limit: attachmentLimit, bytes: attachmentBytes, format: canvasFileFormat },
      canUpload: () => Boolean(workspaceState.requestKey) && !activity.busy,
      canStartDraft: id => Boolean(workspaceState.state.canvasFiles?.[id]) && !activity.busy,
      perform: shellCommands.perform, notice, boardAction,
      uploadFiles: input => request('/api/canvas-files', input),
      createDraft: (id, purpose) => request('/api/conversations', { start: 'project-policy', canvasFileId: id, canvasFilePurpose: purpose }),
      setState: next => { workspaceState.state = next; },
      openConversation: entry => location.assign(conversationsCommands.conversationLocation(entry)),
    });
  }

  return { boardMessages, mount };
}
