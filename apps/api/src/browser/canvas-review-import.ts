import { areaMessageLimit } from './canvas-react/canvas.js';
import { boardAction, notice, projectPath, projectUrl, ui } from './canvas-context.js';
import { activity, bridgeState, editState, navigationState } from './canvas-state.js';
import { bridgeReviewLimit, bridgeReviewTarget, parseBridgeReview, type BridgeReview } from './review-bridge-import.mjs';

type ReviewImportOptions = {
  areaCommands: {
    stageDirectEdit: (editing: NonNullable<typeof editState.screenEditing>) => Promise<void>;
    exitScreenEdit: (closeFrame: boolean, redraw?: boolean) => void;
  };
  shellCommands: { perform: (text: string, action: () => Promise<void>) => Promise<void> };
};

export function createBridge({ areaCommands, shellCommands }: ReviewImportOptions) {
  const dialog = ui['review-bridge-dialog'] as HTMLDialogElement;
  const form = ui['review-bridge-form'] as HTMLFormElement;
  const fileInput = ui['review-bridge-file'] as HTMLInputElement;
  const commentPicker = ui['review-bridge-comment'] as HTMLSelectElement;
  const screenLink = ui['review-bridge-open-screen'] as HTMLAnchorElement;
  const submit = ui['review-bridge-load'] as HTMLButtonElement;
  const status = ui['review-bridge-status']!;
  const commentField = ui['review-bridge-comment-field']!;
  let bridgeReview: BridgeReview | undefined;

  function selectedFrame() {
    const id = navigationState.selected;
    return id === undefined ? undefined : navigationState.frames.get(id);
  }

  function selectedComment() {
    return commentPicker.value ? bridgeReview?.comments[Number(commentPicker.value)] : undefined;
  }

  function renderBridgeReview() {
    const comment = selectedComment();
    const anchor = bridgeReviewTarget(bridgeReview, comment, selectedFrame(), projectPath, location.origin);
    const tooLong = comment && comment.text.length > areaMessageLimit;
    submit.disabled = !comment || Boolean(tooLong);
    submit.textContent = anchor?.strictPath ? '현재 화면에서 요소 찾기' :
      anchor ? '영역과 요청 불러오기' : '캔버스에서 영역 선택';
    status.textContent = tooLong ? '이 코멘트는 수정 요청 한도인 3,500자를 넘습니다.' :
      comment ? (anchor?.strictPath ? '현재 화면에서 위치와 문구 또는 요소 정보가 함께 일치하는 대상을 찾습니다.' :
        anchor ? '캔버스에서 선택된 요소와 요청을 확인한 뒤 AI에게 보낼 수 있습니다.' :
        '현재 HTML에서 위치를 다시 선택하면 가져온 코멘트가 수정 요청에 입력됩니다.') :
        'HTML Review Bridge에서 내보낸 review.json을 선택하세요.';
  }

  function clearComments() {
    bridgeReview = undefined;
    commentPicker.replaceChildren();
    commentField.hidden = true;
    renderBridgeReview();
  }

  function mount() {
    ui['review-bridge-import']!.addEventListener('click', () => {
      const frame = selectedFrame();
      if (activity.busy || !frame?.html) return;
      bridgeState.pendingBridgeReview = undefined;
      screenLink.href = projectUrl('/frame?') + new URLSearchParams({ html: frame.id });
      form.reset();
      clearComments();
      dialog.showModal();
    });

    ui['review-bridge-cancel']!.addEventListener('click', () => dialog.close());

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      clearComments();
      if (!file) return;
      try {
        if (file.size > bridgeReviewLimit) throw new Error('1MB 이하의 review.json 파일을 선택하세요.');
        const source = await file.text();
        if (!dialog.open || fileInput.files?.[0] !== file) return;
        bridgeReview = parseBridgeReview(JSON.parse(source));
        commentPicker.replaceChildren(...bridgeReview.comments.map(({ number, text }, index) =>
          new Option('#' + number + ' ' + text.replace(/\s+/g, ' ').slice(0, 150), String(index))));
        commentField.hidden = false;
        renderBridgeReview();
      } catch (error) {
        if (!dialog.open || fileInput.files?.[0] !== file) return;
        status.textContent = error instanceof SyntaxError ? 'review.json 파일을 읽을 수 없습니다.' :
          error instanceof Error ? error.message : String(error);
      }
    });

    commentPicker.addEventListener('change', renderBridgeReview);

    form.addEventListener('submit', async event => {
      event.preventDefault();
      const frame = selectedFrame();
      const comment = selectedComment();
      if (activity.busy || !frame?.html || !comment || comment.text.length > areaMessageLimit) return;
      if (editState.screenEditing?.direct) {
        const editing = editState.screenEditing;
        await shellCommands.perform('', () => areaCommands.stageDirectEdit(editing));
        if (editing.direct || navigationState.selected !== frame.id || !dialog.open) return;
      }
      const anchor = bridgeReviewTarget(bridgeReview, comment, frame, projectPath, location.origin);
      const reviewImportId = anchor ? ++bridgeState.bridgeImportSequence : undefined;
      bridgeState.pendingBridgeReview = { frameId: frame.id, reviewImportId, text: comment.text };
      dialog.close();
      if (editState.screenEditing) areaCommands.exitScreenEdit(true, false);
      if (anchor) {
        boardAction('workspace:review-import', { id: frame.id, reviewImportId, anchor });
      } else {
        boardAction('workspace:html-open', { id: frame.id, inspect: true });
        notice('가져온 코멘트를 적용할 요소를 선택하세요.', false, true);
      }
    });
  }

  return { mount };
}
