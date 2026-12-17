import { mountBatchSelection } from './canvas-react/canvas.js';
import type { BatchElementName, BatchFrame, BatchKind, BatchSelectionMount } from '../../../../lib/canvas-batch.mjs';
import { board, boardAction, ui, work } from './canvas-context.js';
import { activity, navigationState } from './canvas-state.js';
import { createBatchWork } from './canvas-batch-work.js';

type LinkedPolicy = { id: string; title: string; markdown?: string };
type BatchSelectionOptions = {
  composerCommands: Parameters<typeof createBatchWork>[0];
  deliveryCommands: {
    openDevelopmentRequest(frameId: string, trigger: HTMLElement | null | undefined, options: { openPolicy(): void }): unknown;
  };
  navigationCommands: {
    select(frameId: string): void;
    openTab(tab: 'policy'): void;
  };
  outboxCommands: {
    open(options: {
      frames: readonly BatchFrame[]; trigger: HTMLButtonElement; openBatchAction: (kind: BatchKind) => void;
    }): void;
  };
  policyCommands: {
    startPolicyAuthoring(options: { frameId: string; revise: boolean }): void;
    currentDraft(frameId: string): unknown;
    approved(frameId: string): unknown;
    declined(frameId: string): unknown;
    openEditor(): void;
    framePolicies(frameId: string): readonly LinkedPolicy[];
    activePolicy(frameId: string): LinkedPolicy | null | undefined;
  };
  reviewCommands: {
    openDraftDocument(frameId: string): unknown;
    openPolicyDocument(title: string, markdown: string | undefined, trigger: HTMLElement): unknown;
  };
};
type FrameAction = (frame: BatchFrame) => void;

export function createBatchSelection(
  { composerCommands, deliveryCommands, navigationCommands, outboxCommands, policyCommands, reviewCommands }: BatchSelectionOptions,
) {
  const dialog = ui['batch-policy-dialog'] as HTMLDialogElement;
  const list = ui['batch-policy-list'];
  const batchWork = createBatchWork(composerCommands);
  let react: BatchSelectionMount | undefined;
  let dialogTrigger: HTMLElement | null | undefined;
  const mounted = () => {
    if (!react) throw new TypeError('Batch selection is not mounted.');
    return react;
  };
  const currentFrames = () => react?.frames() ?? [];
  const trigger = (name: BatchElementName) => mounted().elements[name];

  function button(text: string, className: string) {
    const control = document.createElement('button');
    control.type = 'button';
    control.textContent = text;
    control.className = className;
    return control;
  }

  function openTarget(frame: BatchFrame) {
    const selection = mounted();
    if (selection.mode()) selection.stopSelectionMode();
    navigationCommands.select(frame.id);
    boardAction('workspace:show-screen', { id: frame.id, keepBatch: true });
    navigationCommands.openTab('policy');
    ui['tab-policy']?.focus({ preventScroll: true });
  }

  function authorPolicy(frame: BatchFrame) {
    openTarget(frame);
    policyCommands.startPolicyAuthoring({ frameId: frame.id, revise: Boolean(work(frame.id).draft) });
  }

  function requestDevelopment(frame: BatchFrame) {
    void deliveryCommands.openDevelopmentRequest(frame.id, trigger('createRequest'), {
      openPolicy() {
        if (!work(frame.id).draft) {
          authorPolicy(frame);
          return;
        }
        openTarget(frame);
        void reviewCommands.openDraftDocument(frame.id);
      },
    });
  }

  function rowAction(frame: BatchFrame, label: string, action: FrameAction, className = 'secondary') {
    const control = button(label, className);
    control.setAttribute('aria-label', frame.title + ' · ' + label);
    control.addEventListener('click', () => {
      if (activity.busy) return;
      dialog.close();
      action(frame);
    });
    return control;
  }

  function policyAction(frame: BatchFrame, className?: string) {
    const label = work(frame.id).draft ? 'AI로 정책 수정' : 'AI와 정책 작성';
    return rowAction(frame, label, authorPolicy, className);
  }

  function screenRow(frame: BatchFrame, ...actions: HTMLElement[]) {
    const row = document.createElement('li');
    const header = document.createElement('div');
    const title = document.createElement('h3');
    title.textContent = frame.title;
    const controls = document.createElement('div');
    controls.className = 'batch-row-actions';
    controls.append(...actions);
    header.append(title, controls);
    row.append(header);
    return row;
  }

  function showDialog(title: string, opener: HTMLElement | null | undefined, rows: HTMLElement[], frames: readonly BatchFrame[]) {
    dialogTrigger = opener;
    const common = ui['batch-policy-common-actions'];
    if (common) common.hidden = opener !== trigger('reviewPolicies') || frames.length < 2;
    const heading = ui['batch-policy-title'];
    if (heading) heading.textContent = title;
    list?.replaceChildren(...rows);
    dialog.showModal();
  }

  function pendingDraft(frameId: string) {
    return policyCommands.currentDraft(frameId) && !policyCommands.approved(frameId) && !policyCommands.declined(frameId);
  }

  function showActions(kind: BatchKind) {
    const frames = currentFrames();
    if (!frames.length) return;
    const development = kind === 'request';
    if (frames.length > 1) {
      batchWork.open(frames, kind, development ? trigger('createRequest') : trigger('writePolicy'));
      return;
    }
    const rows = frames.map(frame => {
      const actions = development
        ? [rowAction(frame, '개발 요청', requestDevelopment, 'primary')]
        : [policyAction(frame, 'primary'), rowAction(frame, '직접 초안 작성', target => {
          openTarget(target);
          policyCommands.openEditor();
        })];
      const { draft } = work(frame.id);
      const approved = policyCommands.approved(frame.id);
      if (development && !approved) actions.push(policyAction(frame));
      if (!development && pendingDraft(frame.id)) {
        actions.push(rowAction(frame, '저장된 정책 초안 열기', target => {
          openTarget(target);
          void reviewCommands.openDraftDocument(target.id);
        }));
      }
      const row = screenRow(frame, ...actions);
      const status = document.createElement('p');
      status.className = 'screen-notes';
      status.textContent = approved ? '현재 정책 승인됨'
        : pendingDraft(frame.id) ? '정책 초안 · 승인 대기'
        : draft ? '정책 초안 검토 필요' : '작성된 정책 초안 없음';
      row.append(status);
      return row;
    });
    showDialog(development ? '개발 요청할 화면 선택' : '정책을 작성할 화면 선택',
      development ? trigger('createRequest') : trigger('writePolicy'), rows, frames);
  }

  function showPolicies() {
    const frames = currentFrames();
    if (!frames.length) return;
    const rows = frames.map(frame => {
      const openPolicy = rowAction(frame, '정책 화면 열기', openTarget);
      const row = frames.length > 1 ? screenRow(frame, openPolicy) : screenRow(frame, openPolicy, policyAction(frame));

      const linked = new Map(policyCommands.framePolicies(frame.id).map(policy => [policy.id, policy]));
      const approved = policyCommands.activePolicy(frame.id);
      if (approved) linked.set(approved.id, approved);
      const policyList = document.createElement('ul');
      for (const policy of linked.values()) {
        const entry = document.createElement('li');
        const read = button(policy.title, 'batch-policy-link');
        read.disabled = !policy.markdown;
        read.addEventListener('click', () => reviewCommands.openPolicyDocument(policy.title, policy.markdown, read));
        entry.append(read);
        if (policy === approved) {
          const status = document.createElement('span');
          status.className = 'screen-notes';
          status.textContent = '승인 정책';
          entry.append(status);
        }
        policyList.append(entry);
      }
      const { draft } = work(frame.id);
      if (draft && !policyCommands.approved(frame.id)) {
        const entry = document.createElement('li');
        const pending = document.createElement('span');
        pending.textContent = draft.title;
        const status = document.createElement('span');
        status.className = 'screen-notes';
        status.textContent = !policyCommands.currentDraft(frame.id) ? '이전 화면 버전 초안'
          : policyCommands.declined(frame.id) ? '반려된 초안' : '정책 초안 · 승인 대기';
        entry.append(pending, status);
        policyList.append(entry);
      }
      const empty = document.createElement('p');
      empty.className = 'screen-notes';
      empty.textContent = '연결된 정책이 없습니다.';
      row.append(policyList.childElementCount ? policyList : empty);
      return row;
    });
    showDialog('선택한 화면 ' + frames.length.toLocaleString('ko-KR') + '개의 정책', trigger('reviewPolicies'), rows, frames);
  }

  function mount() {
    const selection = react = mountBatchSelection({
      toggleSlot: ui['batch-select-slot']!,
      toolbarSlot: ui['canvas-batch-slot']!,
      post: boardAction,
      catalog: navigationState.frames,
      actions: {
        reviewRequests(frames, opener) { outboxCommands.open({ frames, trigger: opener, openBatchAction: showActions }); },
        createRequest: () => showActions('request'),
        writePolicy: () => showActions('policy'),
        reviewPolicies: showPolicies,
        focusBoard: () => board.focus({ preventScroll: true }),
      },
    });
    ui['batch-policy-close']?.addEventListener('click', () => dialog.close());
    ui['batch-policy-common']?.addEventListener('click', () => {
      dialog.close();
      showActions('policy');
    });
    dialog.addEventListener('close', () => {
      if (document.activeElement === document.body && !document.querySelector('dialog[open]')) {
        dialogTrigger?.focus({ preventScroll: true });
      }
    });
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.isComposing || document.querySelector('dialog[open]')) return;
      if (selection.active()) selection.clear();
    });
  }

  return {
    mount,
    get boardMessages() { return mounted().boardMessages; },
    refresh: () => react?.refresh(),
  };
}
