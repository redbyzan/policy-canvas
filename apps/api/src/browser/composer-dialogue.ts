import type { AttachmentEntry } from '@policy-canvas/contracts/canvas';
import type { ScreenEditValue } from '../../../../lib/composer-edit.mjs';
import type { Conversation, ScreenWork, Workspace } from '../workspace.js';
import { conversationActive, dialogueTarget, request, ui, work } from './canvas-context.js';
import { activity, conversationState, editState, policyState, workspaceState,
  type DialogueArea, type DialogueIntent, type DialoguePending, type FrameEditor, type ScreenEditing } from './canvas-state.js';
import { newDialogueId } from './composer-model.js';
import type { encodeAttachment } from './attachment-encoding.js';

type DraftAttachment = AttachmentEntry & { file: File };
type AreaRequest = { area: DialogueArea; text: string };
type ProposeOptions = { draftAction?: 'create' | 'revise'; draftDigest?: string; includeMessage?: boolean };
type DialogueResult = (Workspace & { cancelled?: false }) | { cancelled: true };

type Options = {
  areaCommands: {
    areaForDialogue: (frameId: string | undefined) => DialogueArea | undefined;
    areaDrafts: Map<string, string>;
    areaDraftKey: (area: DialogueArea) => string;
    stageDirectEdit: () => Promise<void>;
    areaPatch: (edit: ScreenEditing) => ScreenEditValue | null;
    sameAreaPatch: (before: ScreenEditValue | null | undefined, after: ScreenEditValue | null | undefined) => boolean;
    screenEditWork: (editor: FrameEditor) => ScreenWork['screenEdit'];
    recordAreaStep: (edit: ScreenEditing, before: ScreenEditValue | null | undefined) => void;
  };
  attachmentsCommands: {
    attachmentDrafts: Map<string, DraftAttachment[]>;
    attachmentNotices: Map<string, string>;
    encodeAttachment: typeof encodeAttachment;
  };
  conversationsCommands: {
    conversationKey: (frameId?: string, editing?: boolean) => string;
    currentConversation: (frameId: string | undefined) => Conversation | undefined;
    historyPositions: Map<string, number | null>;
    renderHistory: () => void;
    saveHistoryPosition: () => void;
    restoreHistoryPosition: () => void;
    chatReferences: (frameId: string) => string[];
    chatBase: (frameId: string) => { id: string } | null | undefined;
  };
  reviewCommands: { openSavedDraftReview: (frameId: string) => void };
  shellCommands: { perform: (text: string, action: () => Promise<void>) => Promise<void> };
  modelSelection: () => { model: string; effort: string };
  renderComposer: () => void;
};

export function createDialogueRequests({
  areaCommands, attachmentsCommands, conversationsCommands, reviewCommands, shellCommands, modelSelection, renderComposer,
}: Options) {
  function restoreDialogueDraft(key: string, draft: string) {
    if (!draft) return '';
    if (conversationState.messageDrafts.get(key)) return draft;
    conversationState.messageDrafts.set(key, draft);
    if (conversationsCommands.conversationKey() === key) (ui.message as HTMLTextAreaElement).value = draft;
    return '';
  }

  async function stopDialogue() {
    const pending = conversationState.dialoguePending;
    if (!pending || pending.cancelling || pending.key !== conversationsCommands.conversationKey()) return;
    pending.cancelling = true;
    pending.cancelError = '';
    renderComposer();
    if (!pending.requestStarted) {
      pending.cancelledBeforeRequest = true;
      return;
    }
    try {
      const { cancelled } = await request<{ cancelled: boolean }>('/api/dialogue/cancel', {
        frameId: pending.frameId, dialogueId: pending.id, conversationId: pending.conversationId,
      });
      if (cancelled) return;
      pending.cancelError = '응답 중지를 확인하지 못했습니다. 다시 시도해 주세요.';
    } catch (error) {
      pending.cancelError = error instanceof Error ? error.message : String(error);
    }
    if (conversationState.dialoguePending === pending) {
      pending.cancelling = false;
      renderComposer();
    }
  }

  function sendDialogue(intent: DialogueIntent, areaRequest?: AreaRequest, proposeOptions?: ProposeOptions) {
    const frameId = dialogueTarget();
    const { model, effort: reasoningEffort } = modelSelection();
    const effort = reasoningEffort || undefined;
    const editing = intent === 'design';
    const editor = editing ? editState.screenEditing?.editor : undefined;
    const composingMessage = intent !== 'propose' || Boolean(proposeOptions?.includeMessage && (ui.message as HTMLTextAreaElement).value.trim());
    const key = conversationsCommands.conversationKey(frameId, editing);
    const current = () => conversationsCommands.conversationKey() === key && conversationActive();
    const draft = areaRequest?.text ?? (composingMessage ? (ui.message as HTMLTextAreaElement).value : '');
    const text = draft.trim();
    const area = areaRequest?.area ?? areaCommands.areaForDialogue(frameId);
    const { htmlContext: areaContext, ...anchor } = area ?? {};
    const screenSelection = area && anchor;
    const conversationId = editing ? undefined : conversationsCommands.currentConversation(frameId)?.id;
    const files = intent === 'chat' && !areaRequest ? attachmentsCommands.attachmentDrafts.get(key) ?? [] : [];
    if (activity.busy || editState.openingAreaRequest || !conversationState.ready || !frameId || (composingMessage && !text && !files.length) ||
        (editing && (!editState.screenEditing?.selected || frameId !== editor?.frameId))) return;
    const authoringEntry = editing ? undefined : conversationsCommands.currentConversation(frameId);
    const startDigest = work(frameId).draft?.digest;
    const dialogueId = newDialogueId();
    const pending: DialoguePending = conversationState.dialoguePending = { id: dialogueId, key, frameId, conversationId, intent, text, area,
      createdAt: new Date().toISOString(), cancelling: false, attachments: files };
    conversationState.dialogueFeedback.delete(key);
    if (!editing) attachmentsCommands.attachmentNotices.delete(key);
    if (composingMessage) {
      if (areaRequest) areaCommands.areaDrafts.delete(areaCommands.areaDraftKey(areaRequest.area));
      else {
        conversationState.messageDrafts.delete(key);
        const message = ui.message as HTMLTextAreaElement;
        message.value = '';
      }
      conversationState.unreadResponses.delete(key);
      conversationsCommands.historyPositions.set(key, null);
      conversationsCommands.renderHistory();
      if (areaRequest && current()) ui.history!.focus({ preventScroll: true });
    } else conversationsCommands.saveHistoryPosition();
    let savedDraft = false;
    void shellCommands.perform('', async () => {
      conversationsCommands.restoreHistoryPosition();
      try {
        const attachments = files.length ? await Promise.all(files.map(attachmentsCommands.encodeAttachment)) : undefined;
        if (editing) await areaCommands.stageDirectEdit();
        let result: DialogueResult = { cancelled: true };
        if (!pending.cancelledBeforeRequest) {
          pending.requestStarted = true;
          const context = editor ? { artifact: editor.artifact, component: editor.component, designRevision: editor.designRevision } :
            { attachments, references: conversationsCommands.chatReferences(frameId), basePolicyId: conversationsCommands.chatBase(frameId)?.id ?? null };
          const htmlContext = editing && areaContext
            ? { ...areaContext, ...editState.screenEditing?.metrics }
            : undefined;
          result = await request<DialogueResult>('/api/dialogue', { dialogueId, text, intent, model, effort, frameId, conversationId,
            screenSelection, htmlContext, ...(proposeOptions?.draftAction && { draftAction: proposeOptions.draftAction, draftDigest: proposeOptions.draftDigest }), ...(editing && { view: area?.view, areaMode: editState.screenEditing?.areaMode }), ...context });
        }
        if (current()) conversationsCommands.saveHistoryPosition();
        if (result.cancelled) {
          const unrestoredText = restoreDialogueDraft(key, draft);
          conversationState.dialogueFeedback.set(key, { message: '응답을 중지했습니다.', stopped: true, unrestoredText });
          return;
        }
        const edit = editing && current() ? editState.screenEditing : undefined;
        const previousPatch = edit && areaCommands.areaPatch(edit);
        workspaceState.state = result;
        if (edit) {
          edit.original = false;
          const nextPatch = areaCommands.areaPatch(edit);
          if (edit.selection?.htmlContext && !areaCommands.sameAreaPatch(previousPatch, nextPatch)) {
            if (areaCommands.screenEditWork(edit.editor)?.history.at(-1)?.previewResult === 'changed') edit.newPreview = nextPatch;
            areaCommands.recordAreaStep(edit, previousPatch);
          }
        }
        if (files.length) {
          attachmentsCommands.attachmentDrafts.delete(key);
          for (const { preview } of files) if (preview) URL.revokeObjectURL(preview);
        }
        if (composingMessage && conversationsCommands.historyPositions.get(key) != null) conversationState.unreadResponses.add(key);
        const latestDigest = work(frameId).draft?.digest;
        savedDraft = Boolean(authoringEntry?.policyAuthoring && !editing && latestDigest && latestDigest !== startDigest);
        if (!savedDraft && dialogueTarget() === frameId && intent === 'propose' && work(frameId).draft) {
          policyState.editingFrame = undefined;
          policyState.reviewMode = 'changes';
        }
      } catch (error) {
        if (current()) conversationsCommands.saveHistoryPosition();
        const unrestoredText = restoreDialogueDraft(key, draft);
        conversationState.dialogueFeedback.set(key, { message: error instanceof Error ? error.message : String(error), unrestoredText });
      } finally {
        conversationState.dialoguePending = undefined;
        if (current()) {
          conversationsCommands.renderHistory();
          conversationsCommands.restoreHistoryPosition();
        }
      }
    }).then(() => {
      // Review opens only after the shell is idle and only for the conversation that asked for the draft.
      if (savedDraft && !activity.busy && current() && conversationState.activeConversationId === authoringEntry?.id && dialogueTarget() === frameId) {
        reviewCommands.openSavedDraftReview(frameId);
      }
    });
  }

  return { sendDialogue, stopDialogue };
}
