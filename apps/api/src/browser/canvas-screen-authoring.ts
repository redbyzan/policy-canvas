import { dialogueTarget, notice, projectUrl, ui } from './canvas-context.js';
import {
  activity,
  editState,
  navigationState,
  policyState,
  workspaceState,
} from './canvas-state.js';
import type { Conversation, ConversationContent, Workspace } from '../workspace.js';

type Entry = Conversation | undefined;
type Options = {
  conversationsCommands: {
    currentConversation: (frameId: string | undefined) => Entry;
    chatWork: (frameId: string | undefined) => Pick<ConversationContent, 'screenProposal' | 'screenReceipt'>;
    isProjectPolicyConversation: (entry: Entry) => boolean;
  };
  creationCommands: {
    reviewCanvasChange: (path: string, payload: Record<string, unknown>,
      onResult: (result: { state: Workspace }) => Promise<void>) => Promise<unknown>;
  };
  reviewCommands: { setInlinePolicy: (id: string, source: string | undefined) => void };
  startupCommands: { start: (reload: boolean, selected: string | undefined) => Promise<void> };
  workflowCommands: { conversationWorkflow: (entry: Entry) => unknown };
};

export function createAuthoring({ conversationsCommands, creationCommands, reviewCommands, startupCommands, workflowCommands }: Options) {
  function renderScreenAuthoring(frameId: string | undefined) {
    const entry = conversationsCommands.currentConversation(frameId);
    const { screenProposal, screenReceipt } = conversationsCommands.chatWork(frameId);
    const canAuthor = Boolean((workspaceState.screenAuthoring || entry?.canvasFileId) && !editState.screenEditing && !policyState.reviewFrame && ((frameId !== undefined && navigationState.frames.has(frameId)) || conversationsCommands.isProjectPolicyConversation(entry)));
    ui['author-screen']!.hidden = !canAuthor || Boolean(entry?.projectChat || workflowCommands.conversationWorkflow(entry));
    ui['author-screen']!.disabled = activity.busy;
    const staleProposal = screenProposal?.policyDigest && screenProposal.policyDigest !== entry?.workflowPolicy?.digest;
    const showProposal = canAuthor && screenProposal && !staleProposal;
    ui['screen-authoring-card']!.hidden = !showProposal;
    ui['register-authored-screen']!.disabled = activity.busy;
    const preview = ui['authored-screen-preview'] as HTMLIFrameElement;
    if (showProposal) {
      ui['authored-screen-title']!.textContent = screenProposal.spec.title;
      const params = new URLSearchParams({ screen: String(frameId), proposal: screenProposal.id });
      if (entry) params.set('conversation', entry.id);
      const url = projectUrl('/frame?' + params);
      if (preview.getAttribute('src') !== url) preview.src = url;
      ui['authored-screen-policy']!.hidden = !screenProposal.policySource;
      reviewCommands.setInlinePolicy('authored-screen-source', screenProposal.policySource);
    } else if (preview.hasAttribute('src')) preview.removeAttribute('src');
    ui['authored-screen-receipt']!.hidden = Boolean(editState.screenEditing || !screenReceipt);
    if (screenReceipt) {
      const link = ui['open-authored-screen'] as HTMLAnchorElement;
      link.href = projectUrl('/?' + new URLSearchParams({ screen: screenReceipt.id }));
      link.textContent = screenReceipt.title + ' 화면 열기';
    }
  }

  function mount() {
    ui['author-screen']!.addEventListener('click', () => {
      const message = ui.message as HTMLTextAreaElement;
      if (!message.value.trim()) {
        message.value = '새 화면을 만들어 주세요. ';
        message.dispatchEvent(new Event('input', { bubbles: true }));
      }
      message.focus();
    });

    ui['register-authored-screen']!.addEventListener('click', () => {
      const frameId = dialogueTarget();
      const proposalId = conversationsCommands.chatWork(frameId).screenProposal?.id;
      if (!frameId || !proposalId) return;
      const payload = { frameId, proposalId, conversationId: conversationsCommands.currentConversation(frameId)?.id,
        policyDigest: conversationsCommands.chatWork(frameId).screenProposal?.policyDigest };
      void creationCommands.reviewCanvasChange('/api/register-screen', payload, async result => {
        workspaceState.state = result.state;
        await startupCommands.start(true, navigationState.selected);
        notice('화면을 등록하고 전송함에 개발 요청 초안을 저장했습니다.');
        renderScreenAuthoring(frameId);
        ui['open-authored-screen']!.focus({ preventScroll: true });
      });
    });
  }

  return { mount, renderScreenAuthoring };
}
