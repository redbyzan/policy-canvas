import { areaMessageLimit } from './canvas-react/canvas.js';
import { boardAction, notice, projectPath, projectUrl, ui } from './canvas-context.js';
import { activity, bridgeState, editState, navigationState } from './canvas-state.js';
import { bridgeReviewLimit, bridgeReviewTarget, parseBridgeReview } from './review-bridge-import.mjs';

export function createBridge({ areaCommands, shellCommands }) {
  const bridgeDialog = ui['review-bridge-dialog'];
  let bridgeReview;

  function renderBridgeReview() {
    const commentPicker = ui['review-bridge-comment'];
    const comment = bridgeReview?.comments[commentPicker.value];
    const frame = navigationState.frames.get(navigationState.selected);
    const anchor = bridgeReviewTarget(bridgeReview, comment, frame, projectPath, location.origin);
    const tooLong = comment && comment.text.length > areaMessageLimit;
    ui['review-bridge-load'].disabled = !comment || tooLong;
    ui['review-bridge-load'].textContent = anchor?.strictPath ? '현재 화면에서 요소 찾기' :
      anchor ? '영역과 요청 불러오기' : '캔버스에서 영역 선택';
    ui['review-bridge-status'].textContent = tooLong ? '이 코멘트는 수정 요청 한도인 3,500자를 넘습니다.' :
      comment ? (anchor?.strictPath ? '현재 화면에서 위치와 문구 또는 요소 정보가 함께 일치하는 대상을 찾습니다.' :
        anchor ? '캔버스에서 선택된 요소와 요청을 확인한 뒤 AI에게 보낼 수 있습니다.' :
        '현재 HTML에서 위치를 다시 선택하면 가져온 코멘트가 수정 요청에 입력됩니다.') :
        'HTML Review Bridge에서 내보낸 review.json을 선택하세요.';
  }

  function mount() {
    ui['review-bridge-import'].addEventListener('click', () => {
      if (activity.busy || !navigationState.frames.get(navigationState.selected)?.html) return;
      bridgeState.pendingBridgeReview = undefined;
      bridgeReview = undefined;
      ui['review-bridge-open-screen'].href = projectUrl('/frame?') + new URLSearchParams({ html: navigationState.selected });
      ui['review-bridge-form'].reset();
      ui['review-bridge-comment'].replaceChildren();
      ui['review-bridge-comment-field'].hidden = true;
      renderBridgeReview();
      bridgeDialog.showModal();
    });

    ui['review-bridge-cancel'].addEventListener('click', () => bridgeDialog.close());

    ui['review-bridge-file'].addEventListener('change', async () => {
      const input = ui['review-bridge-file'];
      const file = input.files[0];
      bridgeReview = undefined;
      ui['review-bridge-comment'].replaceChildren();
      ui['review-bridge-comment-field'].hidden = true;
      renderBridgeReview();
      if (!file) return;
      try {
        if (file.size > bridgeReviewLimit) throw new Error('1MB 이하의 review.json 파일을 선택하세요.');
        const source = await file.text();
        if (!bridgeDialog.open || input.files[0] !== file) return;
        bridgeReview = parseBridgeReview(JSON.parse(source));
        ui['review-bridge-comment'].replaceChildren(...bridgeReview.comments.map(({ number, text }, index) =>
          new Option('#' + number + ' ' + text.replace(/\s+/g, ' ').slice(0, 150), index)));
        ui['review-bridge-comment-field'].hidden = false;
        renderBridgeReview();
      } catch (error) {
        if (!bridgeDialog.open || input.files[0] !== file) return;
        ui['review-bridge-status'].textContent = error instanceof SyntaxError ? 'review.json 파일을 읽을 수 없습니다.' : error.message;
      }
    });

    ui['review-bridge-comment'].addEventListener('change', renderBridgeReview);

    ui['review-bridge-form'].addEventListener('submit', async event => {
      event.preventDefault();
      const frame = navigationState.frames.get(navigationState.selected);
      const comment = bridgeReview?.comments[ui['review-bridge-comment'].value];
      if (activity.busy || !frame?.html || !comment || comment.text.length > areaMessageLimit) return;
      if (editState.screenEditing?.direct) {
        const editing = editState.screenEditing;
        await shellCommands.perform('', () => areaCommands.stageDirectEdit(editing));
        if (editing.direct || navigationState.selected !== frame.id || !bridgeDialog.open) return;
      }
      const anchor = bridgeReviewTarget(bridgeReview, comment, frame, projectPath, location.origin);
      const reviewImportId = anchor ? ++bridgeState.bridgeImportSequence : undefined;
      bridgeState.pendingBridgeReview = { frameId: frame.id, reviewImportId, text: comment.text };
      bridgeDialog.close();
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
