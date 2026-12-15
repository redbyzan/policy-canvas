import { mountBatchSelection } from './canvas-react/canvas.js';
import { board, boardAction, ui, work } from './canvas-context.js';
import { activity, navigationState } from './canvas-state.js';
import { createBatchWork } from './canvas-batch-work.js';

export function createBatchSelection({ deliveryCommands, navigationCommands, outboxCommands, policyCommands, reviewCommands }) {
  const dialog = ui['batch-policy-dialog'];
  const list = ui['batch-policy-list'];
  const batchWork = createBatchWork();
  let react;
  let dialogTrigger;
  const currentFrames = () => react?.frames() ?? [];
  const trigger = name => react.elements[name];

  function button(text, className) {
    const control = document.createElement('button');
    control.type = 'button';
    control.textContent = text;
    control.className = className;
    return control;
  }

  function openTarget(frame) {
    if (react.mode()) react.stopSelectionMode();
    navigationCommands.select(frame.id);
    boardAction('workspace:show-screen', { id: frame.id, keepBatch: true });
    navigationCommands.openTab('policy');
    ui['tab-policy'].focus({ preventScroll: true });
  }

  function authorPolicy(frame) {
    openTarget(frame);
    policyCommands.startPolicyAuthoring({ frameId: frame.id, revise: Boolean(work(frame.id).draft) });
  }

  function requestDevelopment(frame) {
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

  function rowAction(frame, label, action, className = 'secondary') {
    const control = button(label, className);
    control.setAttribute('aria-label', frame.title + ' · ' + label);
    control.addEventListener('click', () => {
      if (activity.busy) return;
      dialog.close();
      action(frame);
    });
    return control;
  }

  function policyAction(frame, className) {
    const label = work(frame.id).draft ? 'AI로 정책 수정' : 'AI와 정책 작성';
    return rowAction(frame, label, authorPolicy, className);
  }

  function screenRow(frame, ...actions) {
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

  function showDialog(title, opener, rows, frames) {
    dialogTrigger = opener;
    ui['batch-policy-common-actions'].hidden = opener !== trigger('reviewPolicies') || frames.length < 2;
    ui['batch-policy-title'].textContent = title;
    list.replaceChildren(...rows);
    dialog.showModal();
  }

  function pendingDraft(frameId) {
    return policyCommands.currentDraft(frameId) && !policyCommands.approved(frameId) && !policyCommands.declined(frameId);
  }

  function showActions(kind) {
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
    react = mountBatchSelection({
      toggleSlot: ui['batch-select-slot'],
      toolbarSlot: ui['canvas-batch-slot'],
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
    ui['batch-policy-close'].addEventListener('click', () => dialog.close());
    ui['batch-policy-common'].addEventListener('click', () => {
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
      if (react.active()) react.clear();
    });
  }

  return {
    mount,
    get boardMessages() { return react.boardMessages; },
    refresh: () => react?.refresh(),
  };
}
