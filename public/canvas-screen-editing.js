import {
  areaComposer,
  areaMessage,
  board,
  boardAction,
  conversationActive,
  dialogueTarget,
  notice,
  request,
  ui,
  work,
  workspace,
} from './canvas-context.js';
import {
  activity,
  conversationState,
  editState,
  navigationState,
  policyState,
  previewState,
  workspaceState,
} from './canvas-state.js';
import { designBaselineValue, designPropertyLabel, matchesDesignArea } from './composer-edit.mjs';

export function createArea({
  composerCommands,
  conversationsCommands,
  creationCommands,
  navigationCommands,
  shellCommands,
}) {
  const areaDrafts = new Map();

  function screenEditWork(editor = editState.screenEditing?.editor) {
    if (!editor) return;
    const record = work(editor.frameId);
    return [record.screenEdit, ...(record.screenEditArchive ?? [])].find(edit =>
      edit?.artifact === editor.artifact && edit.designRevision === editor.designRevision &&
      [edit.applied, edit.preview].every(value => value === undefined || Object.hasOwn(editor.spacing, value)));
  }

  function editPreviewState(edit) {
    return edit?.preview ? '적용 전' : edit?.applied ? '적용됨' : '시안 없음';
  }

  function renderScreenEdit() {
    ui['screen-edit-controls'].hidden = !editState.screenEditing;
    if (!editState.screenEditing) return;
    const { editor } = editState.screenEditing;
    const edit = screenEditWork();
    const current = edit?.preview ?? edit?.applied;
    const displayed = editState.screenEditing.original ? null : current ?? null;
    const spacing = displayed ? editor.spacing[displayed] : designBaselineValue(editor);
    ui['screen-edit-design'].textContent = editor.design.label + ' · ' + editor.design.version;
    ui['screen-edit-status'].textContent = editState.screenEditing.selected
      ? [editState.screenEditing.original ? '기준 화면' : current ? '편집 시안' : '기준 화면', editor.label,
        designPropertyLabel(editor.property) + ' ' + spacing + 'px', editPreviewState(edit)].join(' · ')
      : '캔버스에서 ' + editor.label + ' 영역을 선택하세요.';
    ui['screen-edit-compare'].hidden = !current || !editState.screenEditing.selected;
    ui['screen-edit-compare'].textContent = editState.screenEditing.original ? '편집 시안 보기' : '기준 화면 보기';
    ui['screen-edit-apply'].hidden = !edit?.preview || !editState.screenEditing.selected;
    ui['screen-edit-discard'].hidden = ui['screen-edit-apply'].hidden;
    ui['screen-edit-reset'].hidden = !edit?.applied || !editState.screenEditing.selected;
    for (const action of ['compare', 'apply', 'discard', 'reset']) ui['screen-edit-' + action].disabled = activity.busy;
    if (editState.screenEditing.original) ui['screen-edit-apply'].disabled = true;
    if (editState.screenEditing.selected && editState.screenEditing.displayed !== displayed) {
      editState.screenEditing.displayed = displayed;
      boardAction('workspace:edit-spacing', { frameId: editor.frameId, designRevision: editor.designRevision, spacing: displayed });
    }
  }

  function exitScreenEdit(closeFrame, redraw = true) {
    if (!editState.screenEditing) return;
    if (conversationActive()) conversationsCommands.saveHistoryPosition();
    editState.screenEditing = undefined;
    editState.openingAreaRequest = undefined;
    workspace.removeAttribute('data-screen-edit');
    if (closeFrame) boardAction('workspace:edit-close');
    composerCommands.loadComposer();
    if (redraw && conversationActive()) navigationCommands.openTab('ai', false);
  }

  function startScreenEdit(area, editor = workspaceState.frameEditor, { preselect = Boolean(area) } = {}) {
    if (activity.busy) return;
    if (editState.screenEditing && !area) return exitScreenEdit(true);
    if (!editor || navigationState.selected !== editor.frameId) return;
    if (area && editState.screenEditing?.selected && editState.screenEditing.editor.designRevision === editor.designRevision) {
      editState.screenEditing.selection = area;
      renderAreaContext();
      return;
    }
    if (conversationActive()) conversationsCommands.saveHistoryPosition();
    navigationState.target = navigationState.selected;
    policyState.reviewFrame = undefined;
    editState.screenEditing = { editor, selected: false, original: false, selection: area };
    previewState.designPreviewRevision = editor.designRevision;
    workspace.setAttribute('data-screen-edit', '');
    composerCommands.loadComposer();
    navigationCommands.openTab('ai');
    boardAction('workspace:edit-open', { frameId: editor.frameId,
      designRevision: editor.designRevision, preselected: preselect ? editor.domId ?? editor.component : undefined });
  }

  function areaForDialogue(frameId) {
    if (editState.screenEditing) return editState.screenEditing.selection;
    return conversationState.dialogueArea?.frameId === frameId ? conversationState.dialogueArea : undefined;
  }

  function areaDraftKey(area) {
    return JSON.stringify([conversationsCommands.conversationKey(area.frameId, false), area.anchor.cssPath]);
  }

  function areaEditor(area) {
    return area && workspaceState.frameEditors.find(editor => editor.frameId === area.frameId && matchesDesignArea(editor, area.anchor));
  }

  function positionAreaComposer() {
    const { clientWidth: width, clientHeight: height } = board;
    const { x, y } = editState.areaPoint ?? {};
    const anchorVisible = x >= 0 && x <= width && y >= 0 && y <= height;
    // The on-screen keyboard can shrink the board past the selected area.
    areaComposer.hidden = !editState.areaComposerOpen || (!anchorVisible && !areaComposer.matches(':focus-within'));
    if (areaComposer.hidden) return;
    const padding = 8;
    const gap = 12;
    const { offsetWidth, offsetHeight } = areaComposer;
    const left = x + gap + offsetWidth + padding <= width ? x + gap : x - gap - offsetWidth;
    const top = y + gap + offsetHeight + padding <= height ? y + gap : y - gap - offsetHeight;
    areaComposer.style.left = Math.max(padding, Math.min(left, width - offsetWidth - padding)) + 'px';
    areaComposer.style.top = Math.max(padding, Math.min(top, height - offsetHeight - padding)) + 'px';
  }

  function renderAreaContext() {
    const attached = conversationActive() ? areaForDialogue(dialogueTarget()) : undefined;
    const visible = editState.selectedArea?.frameId === navigationState.selected ? editState.selectedArea : undefined;
    const editor = areaEditor(visible);
    const property = editor?.property ?? visible?.automaticEdit?.property;
    ui['canvas-selection-name'].textContent = visible?.label ?? '';
    ui['canvas-selection-property'].hidden = !property;
    ui['canvas-selection-property'].textContent = property ? designPropertyLabel(property) : '';
    ui['canvas-selection-send'].textContent = property ? '시안 만들기' : '보내기';
    ui['canvas-selection-send'].disabled = ui['canvas-selection-question'].disabled =
      !visible || !conversationState.ready || activity.busy || Boolean(editState.openingAreaRequest) || !areaMessage.value.trim();
    ui['canvas-selection-question'].hidden = !property;
    positionAreaComposer();
    ui['ai-area-context'].hidden = !attached;
    ui['ai-area-name'].textContent = attached?.label ?? '';
    ui['ai-area-clear'].hidden = Boolean(editState.screenEditing);
  }

  const boardMessages = {
    'board:area'(item) {
      if (item.frameId !== navigationState.selected || !item.anchor?.cssPath || !item.section ||
          typeof item.label !== 'string' || !Number.isFinite(item.point?.x) || !Number.isFinite(item.point?.y) ||
          editState.openingAreaRequest) return;
      editState.selectedArea = { frameId: item.frameId, label: item.label, anchor: item.anchor, section: item.section,
        artifact: navigationState.frames.get(item.frameId)?.artifact ?? workspaceState.project?.artifact };
      if (navigationState.frames.get(item.frameId)?.html && ['padding-block', 'padding-block-start'].includes(item.automaticEdit?.property) &&
          Number.isFinite(item.automaticEdit.baselinePx)) {
        editState.selectedArea.automaticEdit = item.automaticEdit;
      }
      editState.areaPoint = item.point;
      editState.areaComposerOpen = true;
      areaMessage.value = areaDrafts.get(areaDraftKey(editState.selectedArea)) ?? '';
      renderAreaContext();
      if (!areaComposer.hidden && !matchMedia('(pointer: coarse)').matches) areaMessage.focus({ preventScroll: true });
    },
    'board:area-position'(item) {
      if (item.frameId === editState.selectedArea?.frameId && Number.isFinite(item.point?.x) && Number.isFinite(item.point?.y)) {
        editState.areaPoint = item.point;
        positionAreaComposer();
      }
    },
    'board:area-closed'(item) {
      if (item.frameId === editState.selectedArea?.frameId) {
        editState.selectedArea = undefined;
        editState.areaComposerOpen = false;
        renderAreaContext();
      }
    },
    'board:edit-selected'(item) {
      if (item.designRevision && item.designRevision === editState.screenEditing?.editor.designRevision &&
          item.component === editState.screenEditing.editor.component) {
        editState.screenEditing.selected = true;
        if (areaEditor(editState.selectedArea) === editState.screenEditing.editor) editState.screenEditing.selection ??= editState.selectedArea;
        const areaRequest = editState.openingAreaRequest;
        editState.openingAreaRequest = undefined;
        if (areaRequest) composerCommands.sendDialogue('design', areaRequest);
        composerCommands.renderComposer();
        if (!areaRequest && !matchMedia('(pointer: coarse)').matches) ui.message.focus({ preventScroll: true });
      }
    },
    'board:edit-closed'(item) {
      if (item.designRevision && item.designRevision === editState.screenEditing?.editor.designRevision) {
        if (item.switchingScreen && screenEditWork()?.history.some(message => message.policyRequest)) {
          editState.screenEditing.selected = false;
          composerCommands.renderComposer();
        } else exitScreenEdit(false);
      }
    },
    'board:edit-unavailable'(item) {
      if (item.designRevision && item.designRevision === editState.screenEditing?.editor.designRevision) {
        notice('선택 영역과 디자인 규칙이 현재 화면 버전에서 일치하지 않습니다.', true);
      }
    },
  };

  function mount() {
    ui['edit-screen'].addEventListener('click', () => {
      if (!navigationState.frames.get(navigationState.selected)?.html) return startScreenEdit();
      if (editState.screenEditing?.editor.frameId === navigationState.selected) return exitScreenEdit(true);
      if (editState.screenEditing) exitScreenEdit(false);
      boardAction('workspace:html-open', { id: navigationState.selected, inspect: true });
    });

    areaComposer.addEventListener('submit', async event => {
      event.preventDefault();
      const area = editState.selectedArea;
      if (!area || area.frameId !== navigationState.selected || ui['canvas-selection-send'].disabled) return;
      const areaRequest = { area, text: areaMessage.value };
      let editor = areaEditor(area);
      if (event.submitter !== ui['canvas-selection-question'] && (editor || area.automaticEdit)) {
        if (!editor) {
          await shellCommands.perform('', async () => {
            const result = await request('/api/screen-edit/area', {
              frameId: area.frameId, screenSelection: area, automaticEdit: area.automaticEdit,
            });
            workspaceState.state = result.state;
            editor = result.editor;
            if (!workspaceState.frameEditors.some(item => item.designRevision === editor.designRevision)) workspaceState.frameEditors.push(editor);
          });
        }
        if (!editor || area !== editState.selectedArea || area.frameId !== navigationState.selected) return;
        editState.areaComposerOpen = false;
        startScreenEdit(area, editor);
        if (editState.screenEditing.selected) composerCommands.sendDialogue('design', areaRequest);
        else editState.openingAreaRequest = areaRequest;
        composerCommands.renderComposer();
        return;
      }
      editState.areaComposerOpen = false;
      if (conversationActive()) conversationsCommands.saveHistoryPosition();
      if (editState.screenEditing) exitScreenEdit(true, false);
      navigationState.target = area.frameId;
      conversationState.dialogueArea = area;
      policyState.reviewFrame = undefined;
      navigationCommands.openTab('ai');
      composerCommands.loadComposer();
      composerCommands.sendDialogue('chat', areaRequest);
    });

    areaMessage.addEventListener('input', () => {
      if (editState.selectedArea) {
        const key = areaDraftKey(editState.selectedArea);
        if (areaMessage.value) areaDrafts.set(key, areaMessage.value);
        else areaDrafts.delete(key);
      }
      renderAreaContext();
    });

    areaMessage.addEventListener('keydown', event => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        ui['canvas-selection-clear'].click();
      } else if (event.key === 'Enter' && !event.shiftKey && !matchMedia('(pointer: coarse)').matches) {
        event.preventDefault();
        if (!ui['canvas-selection-send'].disabled) areaComposer.requestSubmit(ui['canvas-selection-send']);
      }
    });

    ui['canvas-selection-clear'].addEventListener('click', () => {
      if (conversationState.dialogueArea === editState.selectedArea) conversationState.dialogueArea = undefined;
      editState.selectedArea = undefined;
      editState.areaComposerOpen = false;
      boardAction('workspace:area-clear');
      renderAreaContext();
      board.focus({ preventScroll: true });
    });

    ui['ai-area-clear'].addEventListener('click', () => {
      if (conversationState.dialogueArea === editState.selectedArea) {
        editState.selectedArea = undefined;
        editState.areaComposerOpen = false;
        boardAction('workspace:area-clear');
      }
      conversationState.dialogueArea = undefined;
      renderAreaContext();
      ui.message.focus({ preventScroll: true });
    });

    ui['screen-edit-compare'].addEventListener('click', () => {
      if (!editState.screenEditing?.selected) return;
      editState.screenEditing.original = !editState.screenEditing.original;
      renderScreenEdit();
    });

    for (const action of ['apply', 'discard', 'reset']) {
      ui['screen-edit-' + action].addEventListener('click', () => {
        if (!editState.screenEditing?.selected) return;
        const { editor } = editState.screenEditing;
        const payload = { frameId: editor.frameId, artifact: editor.artifact, designRevision: editor.designRevision, action };
        const refresh = result => {
          workspaceState.state = result;
          if (editState.screenEditing) editState.screenEditing.original = false;
        };
        if (action === 'discard') void shellCommands.perform('', async () => refresh(await request('/api/screen-edit', payload)));
        else void creationCommands.reviewCanvasChange('/api/screen-edit', payload, refresh);
      });
    }
  }

  function renderEditButton() {
    const html = navigationState.frames.get(navigationState.selected)?.html;
    ui['edit-screen'].hidden = !html && (!workspaceState.frameEditor || navigationState.selected !== workspaceState.frameEditor.frameId);
    ui['edit-screen'].textContent = html ? '섹션 수정' : 'AI로 화면 수정';
    ui['edit-screen'].disabled = activity.busy;
    ui['edit-screen'].setAttribute('aria-pressed', String(Boolean(editState.screenEditing)));
  }

  return {
    clearAreaDraft: area => areaDrafts.delete(areaDraftKey(area)),
    areaForDialogue,
    boardMessages,
    editPreviewState,
    exitScreenEdit,
    mount,
    renderAreaContext,
    renderScreenEdit,
    screenEditWork,
    startScreenEdit,
    renderEditButton,
  };
}
