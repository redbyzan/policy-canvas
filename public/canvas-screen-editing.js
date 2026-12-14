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
  bridgeState,
  conversationState,
  editState,
  navigationState,
  policyState,
  previewState,
  workspaceState,
} from './canvas-state.js';
import {
  areaTranslateParts,
  designBaselineValue,
  designPropertyLabel,
  htmlAreaProposalPatch,
  isAreaChildOrder,
  isHtmlAreaPatch,
  isScreenEditValue,
  matchesDesignArea,
} from './composer-edit.mjs';

export function createArea({ composerCommands, conversationsCommands, creationCommands, navigationCommands, shellCommands }) {
  const areaDrafts = new Map();

  function screenEditWork(editor = editState.screenEditing?.editor) {
    if (!editor) return;
    const record = work(editor.frameId);
    return [record.screenEdit, ...(record.screenEditArchive ?? [])].find(edit =>
      edit?.artifact === editor.artifact && edit.designRevision === editor.designRevision &&
      [edit.applied, edit.preview].every(value => value === undefined || isScreenEditValue(editor, value)));
  }

  function editPreviewState(edit) {
    return edit?.preview ? '적용 전' : edit?.applied ? '적용됨' : '시안 없음';
  }

  function setEditField(control, value) {
    if (document.activeElement !== control && control.value !== String(value)) control.value = value;
  }

  function areaPatch(edit = editState.screenEditing) {
    const saved = screenEditWork(edit?.editor);
    return edit?.direct ? edit.direct.patch : saved?.preview ?? saved?.applied ?? null;
  }

  function sameAreaPatch(left, right) {
    return JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
  }

  function canResizeArea(edit) {
    const context = edit.selection?.htmlContext;
    const tag = edit.selection?.anchor.tagName;
    const position = edit.metrics?.computed ?? context?.computed;
    return Boolean(context && tag && !['html', 'body'].includes(tag) && !['contents', 'none'].includes(position?.display));
  }

  function renderAreaColor(name, applied, computed, tokens, originalTokens) {
    const color = ui['area-edit-' + name];
    const picker = ui['area-edit-' + name + '-token'];
    const property = picker.dataset.token;
    const measuredProperty = property === 'border-color' ? 'border-top-color' : property;
    const value = /^#[0-9a-f]{6}$/i.test(applied) ? applied : computed[measuredProperty];
    const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(value ?? '');
    const hex = rgb ? '#' + rgb.slice(1).map(channel => Number(channel).toString(16).padStart(2, '0')).join('') : value;
    if (/^#[0-9a-f]{6}$/i.test(hex)) setEditField(color, hex);
    const token = applied === undefined ? originalTokens?.[measuredProperty] : /^var\(\s*(--[\w-]+)\s*(?:,|\))/.exec(applied)?.[1];
    const choices = Object.keys(tokens).filter(key => CSS.supports('color', tokens[key]) &&
      !/^(?:inherit|initial|unset|revert(?:-layer)?|currentcolor|var\()/i.test(tokens[key]));
    if (token && !choices.includes(token)) choices.unshift(token);
    const signature = choices.join(',');
    if (picker.dataset.choices !== signature) {
      picker.dataset.choices = signature;
      const placeholder = new Option(choices.length ? '색상 토큰' : '사용할 색상 토큰 없음', '');
      placeholder.disabled = true;
      picker.replaceChildren(placeholder, ...choices.map(key => new Option(key.slice(2), key)));
    }
    setEditField(picker, token && choices.includes(token) ? token : '');
  }

  function renderManualEdit(current) {
    const edit = editState.screenEditing;
    const context = edit?.selection?.htmlContext;
    const enabled = Boolean(context);
    const manual = enabled && edit.areaMode !== 'ai';
    ui['area-edit-parent'].hidden = !context?.hasParent;
    ui['area-edit-history'].hidden = !enabled;
    ui['area-edit-modes'].hidden = !enabled;
    ui['area-edit-fields'].hidden = !manual;
    ui['panel-ai'].toggleAttribute('data-area-manual', manual);
    ui['conversation-history'].hidden = manual;
    if (!enabled) return;
    ui['area-edit-manual'].setAttribute('aria-pressed', String(manual));
    ui['area-edit-ai'].setAttribute('aria-pressed', String(!manual));
    ui['area-edit-parent'].disabled = activity.busy || !edit.selected;
    const locked = activity.busy || !edit.selected || edit.original;
    ui['area-edit-inputs'].disabled = locked;
    ui['area-edit-undo'].disabled = locked || !edit.past.length;
    ui['area-edit-redo'].disabled = locked || !edit.future.length;
    ui['area-edit-resize-hint'].hidden = !canResizeArea(edit);
    if (!manual) return;

    const { computed = {}, size = {}, childCount = 0, directText, parentDisplay } = edit.metrics ?? context;
    const styles = (edit.original ? null : current)?.styles ?? {};
    const display = styles.display ?? computed.display;
    const flex = /^(inline-)?flex$/.test(display);
    const grid = /^(inline-)?grid$/.test(display);
    const direction = styles['flex-direction'] ?? computed['flex-direction'];
    const wraps = (styles['flex-wrap'] ?? computed['flex-wrap'])?.startsWith('wrap');
    ui['area-edit-text-field'].hidden = !context.editableText;
    setEditField(ui['area-edit-text'], (edit.original ? null : current)?.text ?? directText ?? '');
    const fontSize = parseFloat(computed['font-size']);
    setEditField(ui['area-edit-font-size'], Number.isFinite(fontSize) ? Math.round(fontSize) : '');
    const weight = computed['font-weight'];
    setEditField(ui['area-edit-font-weight'], ['400', '500', '600', '700'].includes(weight) ? weight : '');
    const textAlign = computed['text-align'];
    setEditField(ui['area-edit-text-align'], ['start', 'center', 'end'].includes(textAlign) ? textAlign : '');
    for (const name of ['width', 'height']) {
      const value = styles[name];
      const mode = /^(fit-content|100%)$/.test(value) ? value : /^\d+(\.\d+)?px$/.test(value) ? 'fixed' : '';
      const control = ui['area-edit-' + name];
      control.options[0].hidden = Boolean(mode);
      control.value = mode;
      const pixels = parseFloat(mode === 'fixed' ? value : computed[name]);
      setEditField(ui['area-edit-' + name + '-px'], Math.round(Number.isFinite(pixels) ? pixels : size[name] ?? 0) || '');
    }

    ui['area-edit-layout'].hidden = !childCount || (!flex && !grid && /^(table|contents|none|ruby)/.test(display));
    ui['area-edit-enable'].hidden = flex || grid;
    ui['area-edit-layout-fields'].hidden = !flex && !grid;
    ui['area-edit-reorder-hint'].hidden = !edit.metrics?.reorderable || locked;
    ui['area-edit-direction'].hidden = !flex;
    ui['area-edit-wrap-field'].hidden = !flex || direction !== 'row';
    ui['area-edit-wrap'].checked = Boolean(wraps);
    for (const button of ui['area-edit-direction'].querySelectorAll('button')) {
      const active = direction === button.value;
      button.setAttribute('aria-pressed', String(active));
    }
    ui['area-edit-align-label'].textContent = grid ? '세로 정렬' : direction?.startsWith('column') ? '가로 정렬' : '세로 정렬';
    const align = (styles['align-items'] ?? computed['align-items'])?.replace(/^flex-/, '');
    setEditField(ui['area-edit-align'], ['start', 'end', 'center', 'stretch'].includes(align) ? align : 'normal');
    const distribution = (styles['justify-content'] ?? computed['justify-content'])?.replace(/^flex-/, '');
    setEditField(ui['area-edit-distribution'], ['start', 'center', 'end', 'space-between'].includes(distribution) ? distribution : 'normal');
    ui['area-edit-distribution-label'].textContent = flex && direction?.startsWith('column') ? '세로로 모으기' : '가로로 모으기';
    const originalTokens = edit.metrics?.colorTokens ?? context.colorTokens;
    const background = Object.entries(styles).findLast(([name]) => name === 'background-color' || name === 'background')?.[1];
    renderAreaColor('background', background, computed, context.tokens ?? {}, originalTokens);
    renderAreaColor('foreground', styles.color, computed, context.tokens ?? {}, originalTokens);
    const border = Object.entries(styles).findLast(([name]) => ['border-color', 'border-top-color', 'border', 'border-top'].includes(name));
    const borderColor = border && (border[0].endsWith('color') ? border[1] :
      border[1].match(/(?:^|\s)(var\(\s*--[\w-]+(?:\s*,[^()]*)?\s*\))$/)?.[1] ?? border[1]);
    renderAreaColor('border-color', borderColor, computed, context.tokens ?? {}, originalTokens);
    const borderStyle = computed['border-top-style'];
    setEditField(ui['area-edit-border-style'], ['none', 'solid', 'dashed', 'dotted', 'double'].includes(borderStyle) ? borderStyle : '');
    for (const name of ['gap', 'padding-inline', 'padding-block', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
      'border-radius', 'border-width']) {
      const value = computed[name === 'border-width' ? 'border-top-width' : name];
      const px = /^\d+(\.\d+)?px$/.test(value) ? Math.round(parseFloat(value)) : value === 'normal' ? 0 : '';
      setEditField(ui['area-edit-' + name], px);
    }
    const tokens = [...new Set(Object.values(edit.editor.spacing))].sort((a, b) => a - b);
    const gapTokens = ui['area-edit-gaps'];
    const values = tokens.join(',');
    if (gapTokens.dataset.values !== values) {
      gapTokens.dataset.values = values;
      gapTokens.replaceChildren(...tokens.map(value => new Option(String(value), String(value))));
    }

    ui['area-edit-position'].hidden = !canResizeArea(edit);
    ui['area-edit-pinned-position'].hidden = !['absolute', 'fixed'].includes(computed.position);
    ui['area-edit-align-self-field'].hidden = !/^(inline-)?(flex|grid)$/.test(parentDisplay);
    const self = computed['align-self']?.replace(/^flex-/, '');
    setEditField(ui['area-edit-align-self'], ['start', 'center', 'end', 'stretch'].includes(self) ? self : 'auto');
    const offset = areaTranslateParts(styles.translate ?? computed.translate);
    for (const [index, axis] of ['x', 'y'].entries()) {
      const input = ui['area-edit-move-' + axis];
      const pixels = /^-?\d+(\.\d+)?px$/.test(offset[index]);
      setEditField(input, pixels ? parseFloat(offset[index]) : '');
      input.placeholder = pixels ? '' : offset[index];
    }
    for (const name of ['left', 'top']) {
      setEditField(ui['area-edit-' + name], /^-?\d+(\.\d+)?px$/.test(computed[name]) ? Math.round(parseFloat(computed[name])) : '');
    }
  }

  function editStyleValue(name, px) {
    if (name === 'gap' || name.startsWith('padding-')) {
      const context = editState.screenEditing.selection.htmlContext;
      const isGapToken = token => /^--(?:.*[-_])?(space|spacing|gap)(?:[-_]|$)/.test(token);
      const token = Object.entries(context.tokens ?? {}).find(([token, value]) => isGapToken(token) && value === px + 'px')?.[0];
      if (token) return 'var(' + token + ')';
    }
    return px + 'px';
  }

  function recordAreaStep(edit, before) {
    edit.past.push(before);
    if (edit.past.length > 50) edit.past.shift();
    edit.future.length = 0;
  }

  function showAreaPatch(edit, patch) {
    const saved = screenEditWork(edit.editor);
    edit.direct = sameAreaPatch(patch, saved?.preview ?? saved?.applied) ? undefined : { patch };
    renderScreenEdit();
  }

  function changeAreaPreview(styles, text, input) {
    const edit = editState.screenEditing;
    if (activity.busy || !edit?.selected || edit.original || !edit.selection?.htmlContext) return;
    const current = areaPatch(edit);
    const patch = htmlAreaProposalPatch({
      styles: Object.entries(styles).map(([property, value]) => ({ property, value })),
      text: text ?? null,
    }, isHtmlAreaPatch(current) ? current : undefined, edit.selection.htmlContext.editableText);
    if (!patch) return notice('이 영역의 시안에서 수정할 수 있는 스타일 수를 넘었습니다.', true);
    if (sameAreaPatch(current, patch)) return;
    if (!input || edit.activeInput !== input) recordAreaStep(edit, current);
    edit.activeInput = input;
    showAreaPatch(edit, patch);
  }

  async function stageDirectEdit(edit = editState.screenEditing) {
    if (!edit?.direct) return;
    const { editor, selection, direct } = edit;
    const { htmlContext: { computed, editableText, tokens }, ...screenSelection } = selection;
    workspaceState.state = await request('/api/screen-edit', {
      frameId: editor.frameId, artifact: editor.artifact, designRevision: editor.designRevision,
      action: 'preview', patch: direct.patch, screenSelection, htmlContext: { computed, editableText, tokens },
    });
    edit.direct = undefined;
  }

  function finishAreaInput(field) {
    if (editState.screenEditing?.activeInput === field) editState.screenEditing.activeInput = undefined;
  }

  function changeAreaGeometry(values, input) {
    const edit = editState.screenEditing;
    const display = edit?.metrics?.computed.display ?? edit?.selection?.htmlContext?.computed.display;
    changeAreaPreview(display === 'inline' ? { display: 'inline-block', ...values } : values, undefined, input);
  }

  function previewAreaInput(field) {
    if (field === ui['area-edit-text']) return changeAreaPreview({}, field.value, field);
    if (field.type === 'color') return changeAreaPreview({ [field.dataset.style]: field.value }, undefined, field);
    const property = field.dataset.length ?? field.dataset.size;
    const axis = field.dataset.translateAxis;
    if ((!property && axis === undefined) || field.value === '' || !field.validity.valid) return;
    const computed = editState.screenEditing?.metrics?.computed ?? editState.screenEditing?.selection?.htmlContext?.computed;
    if (axis !== undefined) {
      const values = areaTranslateParts(areaPatch()?.styles?.translate ?? computed?.translate);
      values[Number(axis)] = field.valueAsNumber + 'px';
      changeAreaGeometry({ translate: values.join(' ') }, field);
      return;
    }
    const values = { [property]: editStyleValue(property, field.valueAsNumber) };
    if (property === 'border-width' && field.valueAsNumber > 0 && ['none', 'hidden'].includes(computed?.['border-top-style'])) {
      values['border-style'] = 'solid';
    }
    if (field.dataset.size) changeAreaGeometry(values, field);
    else changeAreaPreview(values, undefined, field);
  }

  function renderScreenEdit() {
    ui['screen-edit-controls'].hidden = !editState.screenEditing;
    if (!editState.screenEditing) return renderManualEdit();
    const { editor } = editState.screenEditing;
    const edit = screenEditWork();
    const current = areaPatch();
    renderManualEdit(current);
    const displayed = editState.screenEditing.original ? null : current ?? null;
    const html = editor.property === 'html-area';
    const spacing = typeof displayed === 'string' ? editor.spacing[displayed] : designBaselineValue(editor);
    ui['screen-edit-design'].textContent = editor.design.label + ' · ' + editor.design.version;
    ui['screen-edit-status'].textContent = editState.screenEditing.selected
      ? [editState.screenEditing.original ? '기준 화면' : current ? '편집 시안' : '기준 화면', editor.label,
        html ? '' : designPropertyLabel(editor.property) + ' ' + spacing + 'px', editPreviewState(edit)].filter(Boolean).join(' · ')
      : '캔버스에서 ' + editor.label + ' 영역을 선택하세요.';
    ui['screen-edit-compare'].hidden = !current || !editState.screenEditing.selected;
    ui['screen-edit-compare'].textContent = editState.screenEditing.original ? '편집 시안 보기' : '기준 화면 보기';
    const changed = html ? !sameAreaPatch(current, edit?.applied) : Boolean(edit?.preview);
    ui['screen-edit-apply'].hidden = !changed || !editState.screenEditing.selected;
    ui['screen-edit-discard'].hidden = (!changed && !edit?.preview) || !editState.screenEditing.selected;
    ui['screen-edit-reset'].hidden = !edit?.applied || !editState.screenEditing.selected;
    for (const action of ['compare', 'apply', 'discard', 'reset']) ui['screen-edit-' + action].disabled = activity.busy;
    if (editState.screenEditing.original) ui['screen-edit-apply'].disabled = true;
    if (html) ui.message.placeholder = '예: 문구는 그대로 두고, 버튼을 조금 더 넓혀 줘';
    const manual = html && !activity.busy && !editState.screenEditing.original && editState.screenEditing.areaMode === 'manual';
    const resizable = manual && canResizeArea(editState.screenEditing);
    if (editState.screenEditing.selected && (editState.screenEditing.displayed !== displayed || editState.screenEditing.resizable !== resizable ||
        editState.screenEditing.reorderable !== manual)) {
      editState.screenEditing.displayed = displayed;
      editState.screenEditing.resizable = resizable;
      editState.screenEditing.reorderable = manual;
      boardAction(html ? 'workspace:edit-patch' : 'workspace:edit-spacing',
        { frameId: editor.frameId, designRevision: editor.designRevision, [html ? 'patch' : 'spacing']: displayed,
          resizable, reorderable: manual });
    }
  }

  function exitScreenEdit(closeFrame, redraw = true) {
    if (!editState.screenEditing) return;
    const editing = editState.screenEditing;
    if (conversationActive()) conversationsCommands.saveHistoryPosition();
    editState.screenEditing = undefined;
    editState.openingAreaRequest = undefined;
    workspace.removeAttribute('data-screen-edit');
    if (closeFrame) boardAction('workspace:edit-close');
    composerCommands.loadComposer();
    if (redraw && conversationActive()) navigationCommands.openTab('ai', false);
    if (editing.direct && !activity.busy) void shellCommands.perform('', () => stageDirectEdit(editing));
  }

  function startScreenEdit(area, editor = workspaceState.frameEditor, areaMode = 'ai', { preselect = Boolean(area) } = {}) {
    if (activity.busy) return;
    if (editState.screenEditing && !area) return exitScreenEdit(true);
    if (!editor || navigationState.selected !== editor.frameId) return;
    if (area && editState.screenEditing?.selected && editState.screenEditing.editor.designRevision === editor.designRevision) {
      editState.screenEditing.selection = area;
      editState.screenEditing.areaMode = areaMode;
      navigationCommands.openTab('ai');
      return;
    }
    if (conversationActive()) conversationsCommands.saveHistoryPosition();
    navigationState.target = navigationState.selected;
    policyState.reviewFrame = undefined;
    editState.screenEditing = { editor, selected: false, original: false, selection: area, areaMode, past: [], future: [] };
    ui['screen-edit-controls'].open = false;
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
    return area && workspaceState.frameEditors.find(editor => editor.frameId === area.frameId &&
      (editor.property === 'html-area') === Boolean(area.htmlContext) && matchesDesignArea(editor, area.anchor));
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
    const html = visible?.htmlContext;
    const canEdit = Boolean(html || editor);
    const property = html ? undefined : editor?.property;
    ui['canvas-selection-name'].textContent = visible?.label ?? '';
    ui['canvas-selection-property'].hidden = !property;
    ui['canvas-selection-property'].textContent = property ? designPropertyLabel(property) : '';
    ui['canvas-selection-parent'].hidden = !html?.hasParent;
    ui['canvas-selection-parent'].disabled = activity.busy || Boolean(editState.openingAreaRequest);
    ui['canvas-selection-edit'].hidden = !html;
    ui['canvas-selection-edit'].disabled = activity.busy || Boolean(editState.openingAreaRequest);
    ui['canvas-selection-send'].textContent = canEdit ? '시안 만들기' : '보내기';
    ui['canvas-selection-send'].disabled = ui['canvas-selection-question'].disabled =
      !visible || !conversationState.ready || activity.busy || Boolean(editState.openingAreaRequest) || !areaMessage.value.trim();
    ui['canvas-selection-question'].hidden = !canEdit;
    positionAreaComposer();
    ui['ai-area-context'].hidden = !attached;
    ui['ai-area-name'].textContent = attached?.label ?? '';
    ui['ai-area-clear'].hidden = Boolean(editState.screenEditing);
  }

  async function bindAreaEditor(area) {
    const existing = areaEditor(area);
    if (existing) return existing;
    const { htmlContext, ...screenSelection } = area;
    const result = await request('/api/screen-edit/area', {
      frameId: area.frameId, screenSelection, mode: 'html',
    });
    workspaceState.state = result.state;
    if (!workspaceState.frameEditors.some(item => item.designRevision === result.editor.designRevision)) workspaceState.frameEditors.push(result.editor);
    return result.editor;
  }

  async function inspectHtmlArea(area, { mode = editState.screenEditing?.areaMode ?? 'manual', importedDraft, focusManual = false } = {}) {
    if (activity.busy) return;
    if (!focusManual) {
      editState.areaComposerOpen = false;
      renderAreaContext();
    }
    let editor;
    await shellCommands.perform('', async () => {
      await stageDirectEdit();
      editor = await bindAreaEditor(area);
    });
    if (!editor || area !== editState.selectedArea || navigationState.selected !== area.frameId) return;
    editState.areaComposerOpen = false;
    startScreenEdit(area, editor, mode);
    if (focusManual) ui['area-edit-manual'].focus({ preventScroll: true });
    if (importedDraft) {
      const text = ui.message.value && ui.message.value !== importedDraft
        ? ui.message.value + '\n\n' + importedDraft : importedDraft;
      if (text.length <= ui.message.maxLength) {
        ui.message.value = text;
        ui.message.dispatchEvent(new Event('input', { bubbles: true }));
        areaDrafts.delete(areaDraftKey(area));
      }
    }
  }

  const boardMessages = {
    'board:area'(item) {
      if (item.frameId !== navigationState.selected || !item.anchor?.cssPath || !item.section ||
          typeof item.label !== 'string' || !Number.isFinite(item.point?.x) || !Number.isFinite(item.point?.y) ||
          editState.openingAreaRequest || (item.inspectHtml && activity.busy)) return;
      if (item.reviewImportId && item.reviewImportId !== bridgeState.pendingBridgeReview?.reviewImportId) return;
      editState.selectedArea = { frameId: item.frameId, label: item.label, anchor: item.anchor, section: item.section,
        artifact: navigationState.frames.get(item.frameId)?.artifact ?? workspaceState.project?.artifact };
      if (navigationState.frames.get(item.frameId)?.html && item.htmlContext) {
        editState.selectedArea.htmlContext = item.htmlContext;
      }
      editState.areaPoint = item.point;
      editState.areaComposerOpen = true;
      const draftKey = areaDraftKey(editState.selectedArea);
      let draft = areaDrafts.get(draftKey) ?? '';
      const fromBridge = bridgeState.pendingBridgeReview?.frameId === item.frameId && bridgeState.pendingBridgeReview.reviewImportId === item.reviewImportId;
      if (fromBridge) {
        const imported = bridgeState.pendingBridgeReview.text;
        bridgeState.pendingBridgeReview = undefined;
        const combined = draft && draft !== imported ? draft + '\n\n' + imported : imported;
        if (combined.length <= areaMessage.maxLength) {
          draft = combined;
          areaDrafts.set(draftKey, draft);
          notice('');
        } else notice('기존 수정 요청과 가져온 코멘트를 합치면 3,500자를 넘습니다.', true);
      }
      areaMessage.value = draft;
      if (item.inspectHtml && editState.selectedArea.htmlContext) {
        void inspectHtmlArea(editState.selectedArea, fromBridge ? { mode: 'ai', importedDraft: draft } : undefined);
        return;
      }
      renderAreaContext();
      if (!areaComposer.hidden && !matchMedia('(pointer: coarse)').matches) areaMessage.focus({ preventScroll: true });
    },
    'board:review-import-miss'(item) {
      if (bridgeState.pendingBridgeReview?.frameId === item.frameId && bridgeState.pendingBridgeReview.reviewImportId === item.reviewImportId) {
        bridgeState.pendingBridgeReview.reviewImportId = undefined;
        notice('원래 요소를 확정할 수 없습니다. 수정할 요소를 직접 선택하세요.', false, true);
      }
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
        if (!areaRequest && editState.screenEditing.areaMode === 'ai' && !matchMedia('(pointer: coarse)').matches) {
          ui.message.focus({ preventScroll: true });
        }
      }
    },
    'board:edit-resize'(item) {
      if (editState.screenEditing?.editor.designRevision === item.designRevision && editState.screenEditing.resizable &&
          [item.width, item.height].every(value => Number.isInteger(value) && value >= 1 && value <= 4096)) {
        changeAreaGeometry({ width: item.width + 'px', height: item.height + 'px' });
      }
    },
    'board:edit-move'(item) {
      if (editState.screenEditing?.editor.designRevision === item.designRevision && editState.screenEditing.resizable &&
          typeof item.translate === 'string' && CSS.supports('translate', item.translate)) {
        changeAreaGeometry({ translate: item.translate });
      }
    },
    'board:edit-order'(item) {
      if (editState.screenEditing?.editor.designRevision === item.designRevision &&
          editState.screenEditing.editor.component === item.component && editState.screenEditing.reorderable && isAreaChildOrder(item.childOrder)) {
        const current = areaPatch();
        const patch = { styles: {}, ...current, childOrder: item.childOrder };
        if (!sameAreaPatch(current, patch)) {
          editState.screenEditing.activeInput = undefined;
          recordAreaStep(editState.screenEditing, current);
          showAreaPatch(editState.screenEditing, patch);
        }
      }
    },
    'board:edit-metrics'(item) {
      if (editState.screenEditing?.editor.designRevision === item.designRevision &&
          editState.screenEditing.editor.component === item.component && item.metrics?.computed) {
        editState.screenEditing.metrics = item.metrics;
        renderManualEdit(areaPatch());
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
        if (editState.screenEditing.editor.property === 'html-area') exitScreenEdit(true);
        notice('선택 영역과 디자인 규칙이 현재 화면 버전에서 일치하지 않습니다.', true);
      }
    },
  };

  function mount() {
    for (const [action, from, to] of [['undo', 'past', 'future'], ['redo', 'future', 'past']]) {
      ui['area-edit-' + action].addEventListener('click', () => {
        const edit = editState.screenEditing;
        if (activity.busy || edit?.original || !edit?.[from].length) return;
        edit[to].push(areaPatch(edit));
        edit.activeInput = undefined;
        showAreaPatch(edit, edit[from].pop());
      });
    }

    ui['area-edit-fields'].addEventListener('input', event => previewAreaInput(event.target));

    ui['area-edit-fields'].addEventListener('focusout', event => finishAreaInput(event.target));

    ui['area-edit-fields'].addEventListener('change', event => {
      const { target: field } = event;
      if (field.matches('input[type="number"], input[type="color"], textarea')) {
        finishAreaInput(field);
        return;
      }
      if (field === ui['area-edit-wrap']) return changeAreaPreview({ 'flex-wrap': field.checked ? 'wrap' : 'nowrap' });
      if (field === ui['area-edit-border-style'] && field.value) {
        const values = { 'border-style': field.value };
        const width = areaPatch()?.styles?.['border-width'];
        const current = editState.screenEditing?.metrics?.computed ?? editState.screenEditing?.selection?.htmlContext?.computed;
        if (field.value !== 'none' && current?.['border-top-width'] === '0px' && (!width || width === '0px')) values['border-width'] = '1px';
        return changeAreaPreview(values);
      }
      if (field.dataset.style && field.value) return changeAreaPreview({ [field.dataset.style]: field.value });
      if (field.dataset.token && field.value) return changeAreaPreview({ [field.dataset.token]: 'var(' + field.value + ')' });
      if (field.dataset.axis) {
        const property = field.dataset.axis;
        const px = ui['area-edit-' + property + '-px'].valueAsNumber || 1;
        const value = field.value === 'fixed' ? editStyleValue(property, px) : field.value;
        if (value) changeAreaGeometry({ [property]: value });
      }
    });

    ui['area-edit-direction'].addEventListener('click', event => {
      const button = event.target.closest('button[data-style]');
      if (button) changeAreaPreview({ [button.dataset.style]: button.value });
    });

    ui['area-edit-enable'].addEventListener('click', () => changeAreaPreview({ display: 'flex', 'flex-direction': 'column' }));

    ui['area-edit-parent'].addEventListener('click', () => boardAction('workspace:area-parent'));

    for (const mode of ['manual', 'ai']) {
      ui['area-edit-' + mode].addEventListener('click', () => {
        if (!editState.screenEditing) return;
        editState.screenEditing.areaMode = mode;
        composerCommands.renderComposer();
        if (mode === 'ai' && !matchMedia('(pointer: coarse)').matches) ui.message.focus({ preventScroll: true });
      });
    }

    ui['edit-screen'].addEventListener('click', async () => {
      if (!navigationState.frames.get(navigationState.selected)?.html) return startScreenEdit();
      if (editState.screenEditing?.editor.frameId === navigationState.selected) {
        const editing = editState.screenEditing;
        if (editing.direct) await shellCommands.perform('', () => stageDirectEdit(editing));
        if (!editing.direct && editState.screenEditing === editing) exitScreenEdit(true);
        return;
      }
      if (editState.screenEditing) exitScreenEdit(false);
      boardAction('workspace:html-open', { id: navigationState.selected, inspect: true });
    });

    ui['canvas-selection-edit'].addEventListener('click', () => {
      if (editState.selectedArea?.frameId !== navigationState.selected || !editState.selectedArea?.htmlContext || ui['canvas-selection-edit'].disabled) return;
      void inspectHtmlArea(editState.selectedArea, { mode: 'manual', focusManual: true });
    });

    areaComposer.addEventListener('submit', async event => {
      event.preventDefault();
      const area = editState.selectedArea;
      if (!area || area.frameId !== navigationState.selected || ui['canvas-selection-send'].disabled) return;
      const areaRequest = { area, text: areaMessage.value };
      let editor = areaEditor(area);
      if (event.submitter !== ui['canvas-selection-question'] && (editor || area.htmlContext)) {
        await shellCommands.perform('', async () => {
          await stageDirectEdit();
          editor ??= await bindAreaEditor(area);
        });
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

    ui['canvas-selection-parent'].addEventListener('click', () => boardAction('workspace:area-parent'));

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
      composerCommands.renderComposer();
    });

    for (const action of ['apply', 'discard', 'reset']) {
      ui['screen-edit-' + action].addEventListener('click', () => {
        if (!editState.screenEditing?.selected) return;
        const editing = editState.screenEditing;
        const { editor } = editing;
        const payload = { frameId: editor.frameId, artifact: editor.artifact, designRevision: editor.designRevision, action };
        const refresh = result => {
          workspaceState.state = result;
          editing.direct = undefined;
          editing.past.length = editing.future.length = 0;
          editing.original = false;
        };
        if (action === 'discard') {
          if (screenEditWork()?.preview) void shellCommands.perform('', async () => refresh(await request('/api/screen-edit', payload)));
          else refresh(workspaceState.state);
          renderScreenEdit();
        } else void creationCommands.reviewCanvasChange('/api/screen-edit', payload, refresh, undefined,
          action === 'apply' ? () => stageDirectEdit(editing) : undefined);
      });
    }
  }

  return {
    areaDraftKey,
    areaDrafts,
    areaForDialogue,
    areaPatch,
    boardMessages,
    editPreviewState,
    exitScreenEdit,
    mount,
    recordAreaStep,
    renderAreaContext,
    renderScreenEdit,
    sameAreaPatch,
    screenEditWork,
    stageDirectEdit,
    startScreenEdit,
  };
}
