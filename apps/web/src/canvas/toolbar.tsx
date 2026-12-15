import { useSyncExternalStore } from 'react';
import type { CanvasBatch } from './batch.ts';
import type { BatchFrame, BatchViewStore } from './batch-view.ts';

export type BatchActions = {
  /** Legacy imperative dialogs; always receive the live DOM trigger and current frames. */
  reviewRequests(frames: readonly BatchFrame[], trigger: HTMLButtonElement): void;
  createRequest(): void;
  writePolicy(): void;
  reviewPolicies(): void;
  focusBoard(): void;
};
export type BatchElements = Partial<Record<'toggle' | 'createRequest' | 'writePolicy' | 'reviewPolicies', HTMLButtonElement | null>>;
type Props = { view: BatchViewStore; send: CanvasBatch['send']; actions: BatchActions; elements: BatchElements };

const useView = (view: BatchViewStore) => useSyncExternalStore(view.subscribe, view.getSnapshot);

export function BatchToggle({ view, send, actions, elements }: Props) {
  const { selection, catalogSize } = useView(view);
  return (
    <button id="batch-select-toggle" type="button" className="tool" aria-pressed={selection.mode}
      title="드래그로 선택하고 Shift를 누른 채 드래그하면 선택에 추가합니다." disabled={!catalogSize}
      ref={node => { elements.toggle = node; }}
      onClick={() => {
        if (selection.mode) send({ type: 'workspace:batch-clear' });
        else {
          send({ type: 'workspace:batch-mode', enabled: true });
          actions.focusBoard();
        }
      }}>여러 화면 선택</button>
  );
}

export function BatchToolbar({ view, send, actions, elements }: Props) {
  const { selection, frames } = useView(view);
  const count = frames.length;
  return (
    <section className="canvas-batch" id="canvas-batch" aria-label="선택한 화면 작업" hidden={!selection.mode && !count}>
      <p id="canvas-batch-status" role="status" aria-atomic="true">
        {count ? `${count.toLocaleString('ko-KR')}개 화면 선택` : '화면을 둘러싸도록 드래그하거나 화면을 눌러 선택하세요.'}
      </p>
      <button type="button" id="batch-review-requests" className="secondary" aria-haspopup="dialog" hidden={!count}
        onClick={event => { if (count) actions.reviewRequests(frames, event.currentTarget); }}>개발 요청 보기</button>
      <button type="button" id="batch-create-request" className="primary" aria-haspopup="dialog" hidden={!count}
        ref={node => { elements.createRequest = node; }} onClick={actions.createRequest}>개발 요청</button>
      <button type="button" id="batch-review-policies" className="secondary" aria-haspopup="dialog" hidden={!count}
        ref={node => { elements.reviewPolicies = node; }} onClick={actions.reviewPolicies}>정책 확인</button>
      <button type="button" id="batch-write-policy" className="secondary" aria-haspopup="dialog" hidden={!count}
        ref={node => { elements.writePolicy = node; }} onClick={actions.writePolicy}>정책 작성</button>
      <button type="button" id="batch-clear" className="tool"
        onClick={() => { send({ type: 'workspace:batch-clear' }); elements.toggle?.focus({ preventScroll: true }); }}>
        {count ? '선택 해제' : '취소'}
      </button>
    </section>
  );
}
