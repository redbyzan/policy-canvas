import { mountAreaSelection, mountAreaToolbar, mountManualAreaFields, mountScreenAreaStatus, manualAreaView } from './canvas-react/canvas.js';
import {
  board,
  boardAction,
  canvasHistory,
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
  type DialogueArea,
  type FrameEditor,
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

import type { AreaMetrics, ScreenAreaAction, ScreenAreaStatusPatch } from '../../../../lib/canvas-screen-area.mjs';
import type { HtmlAreaPatch, ScreenEditValue } from '../../../../lib/composer-edit.mjs';
import type { AreaViewControl, ScreenSelection } from '../../../../lib/screen-selection.mjs';
import type { Message } from '../../../../lib/policy.mjs';
import type { ScreenWork, Workspace } from '../workspace.js';
import type {
  AreaDraft, AreaMode, AreaSelection, AreaValue, EditMetrics, HtmlContext, PausedEdit, ScreenEditing,
} from './canvas-area-state.js';
import type { createComposer } from './canvas-composer.js';
import type { createConversations } from './canvas-conversation-flow.js';
import type { createCreation } from './canvas-creation.js';
import type { createNavigation } from './canvas-navigation.js';
import type { createShell } from './canvas-workspace-view.js';

type SavedAreaEditor = FrameEditor & { selector: string };

/** Messages the board posts for the area editor; the board owns the contract, so fields are read defensively. */
type BoardPoint = { x?: unknown; y?: unknown; region?: { top?: unknown; bottom?: unknown } };
type BoardAreaItem = {
  frameId: string; anchor?: ScreenSelection['anchor']; section?: ScreenSelection['section']; label?: unknown; point?: BoardPoint;
  inspectHtml?: boolean; reviewImportId?: number; htmlContext?: HtmlContext; view?: AreaViewControl[];
};
type EditItem = { designRevision?: string; component?: string };
type AreaCommands = {
  composerCommands: Pick<ReturnType<typeof createComposer>, 'renderComposer' | 'loadComposer' | 'openModelPicker' | 'sendDialogue' | 'setEditingPlaceholder'>;
  conversationsCommands: Pick<ReturnType<typeof createConversations>, 'saveHistoryPosition' | 'conversationKey'>;
  creationCommands: Pick<ReturnType<typeof createCreation>, 'reviewCanvasChange'>;
  navigationCommands: Pick<ReturnType<typeof createNavigation>, 'openTab' | 'select'>;
  shellCommands: Pick<ReturnType<typeof createShell>, 'perform' | 'renderWork'>;
};
type StartOptions = { preselect?: boolean; resume?: PausedEdit; fromConversation?: boolean };
type InspectOptions = { mode?: AreaMode; importedDraft?: string; focusManual?: boolean };
type SavedEdit = NonNullable<ScreenWork['screenEdit']>;

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const coarsePointer = () => matchMedia('(pointer: coarse)').matches;
const isPoint = (value: BoardPoint | undefined): value is NonNullable<typeof editState.areaPoint> =>
  finite(value?.x) && finite(value?.y) &&
  (value.region === undefined || (finite(value.region?.top) && finite(value.region?.bottom) && value.region.top <= value.region.bottom));
const isSize = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 4096;
const hasComputed = (metrics: AreaMetrics | undefined): metrics is EditMetrics => Boolean(metrics?.computed);
/** Ids are static markup, so lookups are non-optional; the message box and area fields are narrowed to their tags. */
const el = (id: string) => ui[id]!;
const messageField = () => el('message') as HTMLTextAreaElement;
const workspaceRoot = () => workspace!;
const pausedFor = (frameId: string | undefined) => frameId === undefined ? undefined : editState.pausedScreenEdits.get(frameId);
const isObjectPatch = (patch: AreaValue | undefined): patch is HtmlAreaPatch => typeof patch === 'object' && patch !== null;
const patchStyles = (patch: AreaValue | undefined) => isObjectPatch(patch) ? patch.styles : undefined;
const hasSelector = (editor: FrameEditor): editor is SavedAreaEditor => Boolean(editor.selector);

export function createArea({ composerCommands, conversationsCommands, creationCommands, navigationCommands, shellCommands }: AreaCommands) {
  const areaDrafts = new Map<string, string>();
  const narrow = matchMedia('(max-width: 600px)');
  let preparingArea: AreaSelection | undefined;
  let shownAreaProgress: { frameId: string; selector: string; status: string } | undefined;
  let previewCheckSequence = 0;
  let directSaveTimer: ReturnType<typeof setTimeout> | undefined;
  const screenStatus = mountScreenAreaStatus(el('screen-edit-controls'), runEditAction);
  const selectionView = mountAreaSelection({
    composer: el('canvas-selection-slot'),
    progress: el('canvas-area-progress-slot'),
    attached: el('ai-area-context-slot'),
  }, {
    submit: submitAreaRequest,
    updateDraft: updateAreaDraft,
    close() {
      clearAreaSelection();
      board.focus({ preventScroll: true });
    },
    edit() {
      if (editState.selectedArea?.frameId !== navigationState.selected || !editState.selectedArea?.htmlContext ||
          activity.busy || editState.openingAreaRequest) return;
      void inspectHtmlArea(editState.selectedArea, { mode: 'manual', focusManual: true });
    },
    selectParent: () => boardAction('workspace:area-parent'),
    detach: detachArea,
    selectModel() {
      policyState.reviewFrame = undefined;
      navigationCommands.openTab('ai');
      composerCommands.openModelPicker();
    },
  });
  const { form: areaComposer, message: areaMessage } = selectionView;
  const manualFields = el('area-edit-fields');
  const manualView = mountManualAreaFields(manualFields);
  const toolbar = mountAreaToolbar({
    modes: el('area-edit-modes-slot'), history: el('area-edit-history-slot'),
  }, {
    setMode(mode) {
      if (!editState.screenEditing) return;
      editState.screenEditing.areaMode = mode;
      composerCommands.renderComposer();
      if (mode === 'ai' && !coarsePointer()) messageField().focus({ preventScroll: true });
    },
    selectParent: () => boardAction('workspace:area-parent'),
    history(action) {
      const edit = editState.screenEditing;
      const [from, to] = action === 'undo' ? (['past', 'future'] as const) : (['future', 'past'] as const);
      if (activity.busy || edit?.original || !edit?.[from].length) return;
      edit[to].push(areaPatch(edit));
      edit.activeInput = undefined;
      showAreaPatch(edit, edit[from].pop() ?? null);
    },
  });

  let measurementId = 0;
  let finishMeasurement: ((id: number, metrics: EditMetrics) => void) | undefined;
  function measureEditingArea(edit: ScreenEditing): Promise<EditMetrics> {
    const { frameId, designRevision } = edit.editor;
    const measurement = ++measurementId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        finishMeasurement = undefined;
        reject(new Error('선택한 영역을 확인할 수 없습니다. 영역을 다시 열어 주세요.'));
      }, 3000);
      finishMeasurement = (id, metrics) => {
        if (measurement !== id || edit !== editState.screenEditing) return;
        clearTimeout(timer);
        finishMeasurement = undefined;
        resolve(metrics);
      };
      boardAction('workspace:edit-patch', { frameId, designRevision, measurement });
    });
  }

  function screenEditWork(editor: FrameEditor | undefined = editState.screenEditing?.editor): SavedEdit | undefined {
    if (!editor) return;
    const record = work(editor.frameId);
    return [record.screenEdit, ...(record.screenEditArchive ?? [])].find((edit): edit is SavedEdit =>
      edit?.artifact === editor.artifact && edit.designRevision === editor.designRevision &&
      [edit.applied, edit.preview].every(value => value === undefined || isScreenEditValue(editor, value)));
  }

  function editPreviewState(edit: Pick<SavedEdit, 'preview' | 'applied'> | undefined) {
    return edit?.preview ? '적용 전' : edit?.applied ? '적용됨' : '시안 없음';
  }

  function areaPatch(edit: Pick<ScreenEditing, 'editor' | 'direct'> | undefined = editState.screenEditing): AreaValue {
    const saved = screenEditWork(edit?.editor);
    return edit?.direct ? edit.direct.patch : saved?.preview ?? saved?.applied ?? null;
  }

  function sameAreaPatch(left: AreaValue | undefined, right: AreaValue | undefined) {
    return JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
  }

  function canResizeArea(edit: ScreenEditing) {
    const context = edit.selection?.htmlContext;
    const tag = edit.selection?.anchor.tagName;
    const position = edit.metrics?.computed ?? context?.computed;
    return Boolean(context && tag && !['html', 'body'].includes(tag) && !['contents', 'none'].includes(position?.display ?? ''));
  }

  function renderManualEdit(current?: AreaValue) {
    const edit = editState.screenEditing;
    const context = edit?.selection?.htmlContext;
    const enabled = Boolean(context);
    const manual = enabled && edit?.areaMode !== 'ai';
    const parentDisabled = activity.busy || !edit?.selected;
    const locked = parentDisabled || Boolean(edit?.original);
    toolbar.set({
      visible: enabled, manual, hasParent: Boolean(context?.hasParent), parentDisabled,
      undoDisabled: locked || !edit?.past.length,
      redoDisabled: locked || !edit?.future.length,
    });
    el('panel-ai').toggleAttribute('data-area-manual', manual);
    el('conversation-history').hidden = manual;
    if (!manual || !edit || !context) {
      manualView.render({ visible: false });
      return;
    }

    manualView.render(manualAreaView({
      context, metrics: edit.metrics, patch: edit.original || !isObjectPatch(current) ? undefined : current,
      spacing: edit.editor.spacing, locked, resizable: canResizeArea(edit),
    }));
  }

  function editStyleValue(name: string, px: number) {
    if (name === 'gap' || name.startsWith('padding-')) {
      const context = editState.screenEditing?.selection?.htmlContext;
      const isGapToken = (token: string) => /^--(?:.*[-_])?(space|spacing|gap)(?:[-_]|$)/.test(token);
      const token = Object.entries(context?.tokens ?? {}).find(([token, value]) => isGapToken(token) && value === px + 'px')?.[0];
      if (token) return 'var(' + token + ')';
    }
    return px + 'px';
  }

  function recordAreaStep(edit: Pick<ScreenEditing, 'past' | 'future'>, before: AreaValue) {
    edit.past.push(before);
    if (edit.past.length > 50) edit.past.shift();
    edit.future.length = 0;
  }

  function showAreaPatch(edit: ScreenEditing, patch: AreaValue) {
    const saved = screenEditWork(edit.editor);
    edit.direct = sameAreaPatch(patch, saved?.preview ?? saved?.applied) ? undefined : { patch };
    clearTimeout(directSaveTimer);
    if (edit.direct) directSaveTimer = setTimeout(() => {
      if (editState.screenEditing === edit && !activity.busy) void shellCommands.perform('', () => stageDirectEdit(edit));
    }, 300);
    renderScreenEdit();
  }

  function changeAreaPreview(styles: Record<string, string>, text?: string, input?: HTMLElement) {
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

  async function stageDirectEdit(edit: ScreenEditing | undefined = editState.screenEditing) {
    if (!edit?.direct) return;
    clearTimeout(directSaveTimer);
    const { editor, selection, direct } = edit;
    if (!selection?.htmlContext) return;
    const { htmlContext: { computed, editableText, tokens }, ...screenSelection } = selection;
    workspaceState.state = await request<Workspace>('/api/screen-edit', {
      frameId: editor.frameId, artifact: editor.artifact, designRevision: editor.designRevision,
      action: 'preview', patch: direct.patch, screenSelection, htmlContext: { computed, editableText, tokens },
      view: selection.view, areaMode: edit.areaMode,
    });
    if (edit.direct === direct) edit.direct = undefined;
  }

  /** The manual fields are inputs, selects and a textarea; the delegated listeners read their shared control properties. */
  type AreaField = HTMLInputElement;

  function finishAreaInput(field: AreaField) {
    if (editState.screenEditing?.activeInput === field) editState.screenEditing.activeInput = undefined;
  }

  function changeAreaGeometry(values: Record<string, string>, input?: HTMLElement) {
    const edit = editState.screenEditing;
    const display = edit?.metrics?.computed.display ?? edit?.selection?.htmlContext?.computed.display;
    changeAreaPreview(display === 'inline' ? { display: 'inline-block', ...values } : values, undefined, input);
  }

  function previewAreaInput(field: AreaField) {
    if (field.id === 'area-edit-text') return changeAreaPreview({}, field.value, field);
    if (field.type === 'color') return changeAreaPreview({ [field.dataset.style!]: field.value }, undefined, field);
    const property = field.dataset.length ?? field.dataset.size;
    const axis = field.dataset.translateAxis;
    if ((!property && axis === undefined) || field.value === '' || !field.validity.valid) return;
    const computed = editState.screenEditing?.metrics?.computed ?? editState.screenEditing?.selection?.htmlContext?.computed;
    if (axis !== undefined) {
      const values = areaTranslateParts(patchStyles(areaPatch())?.translate ?? computed?.translate);
      values[Number(axis)] = field.valueAsNumber + 'px';
      changeAreaGeometry({ translate: values.join(' ') }, field);
      return;
    }
    if (property === undefined) return;
    const values: Record<string, string> = { [property]: editStyleValue(property, field.valueAsNumber) };
    if (property === 'border-width' && field.valueAsNumber > 0 && ['none', 'hidden'].includes(computed?.['border-top-style'] ?? '')) {
      values['border-style'] = 'solid';
    }
    if (field.dataset.size) changeAreaGeometry(values, field);
    else changeAreaPreview(values, undefined, field);
  }

  function renderScreenEdit() {
    const screenEditing = editState.screenEditing;
    if (!screenEditing) {
      screenStatus.render({ visible: false });
      return renderManualEdit();
    }
    const buttons: NonNullable<ScreenAreaStatusPatch['buttons']> = {};
    const view: ScreenAreaStatusPatch = { visible: true, buttons };
    const button = (name: ScreenAreaAction, state: NonNullable<ScreenAreaStatusPatch['buttons']>[ScreenAreaAction]) => {
      buttons[name] = { ...buttons[name], ...state };
    };
    const { editor } = screenEditing;
    const edit = screenEditWork();
    const current = areaPatch();
    renderManualEdit(current);
    const displayed = screenEditing.original ? null : current ?? null;
    const html = editor.property === 'html-area';
    const spacing = typeof displayed === 'string' ? editor.spacing[displayed] : designBaselineValue(editor);
    view.design = editor.design.label + ' · ' + editor.design.version;
    view.status = screenEditing.selected
      ? [screenEditing.original ? '기준 화면' : current ? '편집 시안' : '기준 화면', editor.label,
        html ? '' : designPropertyLabel(editor.property) + ' ' + spacing + 'px', editPreviewState(edit)].filter(Boolean).join(' · ')
      : '캔버스에서 ' + editor.label + ' 영역을 선택하세요.';
    button('compare', { hidden: !current || !screenEditing.selected, label: screenEditing.original ? '편집 시안 보기' : '기준 화면 보기' });
    const changed = html ? !sameAreaPatch(current, edit?.applied) : Boolean(edit?.preview);
    const manual = html && !activity.busy && !screenEditing.original && screenEditing.areaMode === 'manual';
    const resizable = manual && canResizeArea(screenEditing);
    if (screenEditing.selected && (screenEditing.displayed !== displayed || screenEditing.resizable !== resizable ||
        screenEditing.reorderable !== manual || screenEditing.applied !== edit?.applied)) {
      const verify = html && screenEditing.verifiesPreview && changed && !screenEditing.original
        ? ++previewCheckSequence : undefined;
      const comparePrevious = Boolean(verify && screenEditing.newPreview === displayed);
      if (verify) {
        screenEditing.previewCheck = { id: verify, patch: displayed, comparePrevious };
        if (comparePrevious) screenEditing.newPreview = undefined;
      }
      screenEditing.displayed = displayed;
      screenEditing.resizable = resizable;
      screenEditing.reorderable = manual;
      screenEditing.applied = edit?.applied;
      boardAction(html ? 'workspace:edit-patch' : 'workspace:edit-spacing',
        { frameId: editor.frameId, designRevision: editor.designRevision, [html ? 'patch' : 'spacing']: displayed,
          applied: edit?.applied, resizable, reorderable: manual, verify, comparePrevious });
    }
    const verified = !html || !screenEditing.verifiesPreview || screenEditing.previewCheck?.changed === true;
    const latest = edit?.history.filter(item => item.role === 'assistant' && !item.replyKind).at(-1);
    const previous = html && !screenEditing.direct && (screenEditing.noNewVisiblePreview === current ||
      latest?.previewResult === 'unchanged' || latest?.previewResult === undefined && Boolean(latest?.policyRequest));
    button('apply', { label: previous ? '이전 시안 확정' : '시안 확정',
      hidden: !changed || !screenEditing.selected || (html && !screenEditing.original && !verified) });
    button('discard', { hidden: (!changed && !edit?.preview) || !screenEditing.selected });
    button('reset', { hidden: !edit?.applied || !screenEditing.selected });
    button('view-html', { hidden: !html || !changed || !verified || !screenEditing.selected });
    button('reopen', { hidden: !screenEditing.unavailable });
    for (const action of ['compare', 'apply', 'discard', 'reset', 'view-html'] as const) button(action, { disabled: activity.busy });
    if (screenEditing.original) button('apply', { disabled: true });
    if (html) {
      composerCommands.setEditingPlaceholder('선택 영역의 구성을 묻거나 수정할 내용을 입력하세요.');
      view.designHidden = true;
      view.status = screenEditing.unavailable ? '이전 대화를 볼 수 있습니다. 편집하려면 시안 영역을 다시 여세요.'
        : !screenEditing.selected ? '선택한 영역을 준비하는 중…'
        : screenEditing.original ? '원본 보는 중'
          : changed ? verified ? previous ? '이전 요청의 시안을 표시하고 있습니다.' : '시안을 화면에 표시했습니다.'
            : screenEditing.previewCheck?.changed === false ? '화면에서 표시할 수 있는 변경을 확인하지 못했습니다.'
              : '시안을 화면에 반영하는 중…'
            : edit?.applied ? '시안 적용됨'
              : latest?.policyRequest ? '해당 동작은 현재 시안에서 재현할 수 없습니다.'
                : latest?.previewResult === 'unchanged' ? '새로 표시할 시안이 없습니다.' : '';
      view.visible = Boolean(view.status);
      button('compare', { label: screenEditing.original ? '시안 보기' : '원본 보기',
        hidden: buttons.compare?.hidden || (changed && !screenEditing.original && !verified) });
    } else view.designHidden = false;
    screenStatus.render(view);
  }

  function visibleDraft(editing: ScreenEditing) {
    const patch = editing.direct ? editing.direct.patch : screenEditWork(editing.editor)?.preview;
    return isHtmlAreaPatch(patch) && sameAreaPatch(patch, editing.verifiedPatch) ? patch : null;
  }

  function pauseScreenEdit(editing: ScreenEditing) {
    const { editor, selection } = editing;
    if (!editing.selected || !editing.verifiesPreview || !selection?.htmlContext) return;
    const saved = screenEditWork(editor);
    const draft: AreaDraft = {
      selector: editor.selector,
      component: editor.component,
      anchor: saved?.resume?.selection.anchor ?? selection.anchor,
      textQuotes: savedAreaQuotes(savedAreaSelections(editor, saved)),
      view: selection.view,
      applied: saved?.applied ?? null,
      patch: visibleDraft(editing),
      conversation: saved?.history.length ? editor.designRevision : undefined,
    };
    editState.pausedScreenEdits.set(editor.frameId, { editing, draft });
    return draft;
  }

  function isSavedAreaEditor(editor: FrameEditor): editor is SavedAreaEditor {
    const frame = navigationState.frames.get(editor.frameId);
    return Boolean(frame?.html && editor.property === 'html-area' && editor.artifact === frame.artifact && hasSelector(editor));
  }

  function savedAreaEditor(frameId: string, designRevision: string | undefined) {
    if (!designRevision) return;
    return workspaceState.frameEditors.find((editor): editor is SavedAreaEditor =>
      editor.frameId === frameId && editor.designRevision === designRevision && isSavedAreaEditor(editor));
  }

  function savedAreaSelections(editor: FrameEditor, edit: SavedEdit | undefined) {
    return (edit?.history ?? []).flatMap(({ policyRequest }) => {
      const area = policyRequest?.area;
      return area?.artifact === editor.artifact && matchesDesignArea(editor, area.anchor) ? [area] : [];
    });
  }

  function savedAreaQuotes(selections: ScreenSelection[]) {
    return [...new Set(selections.map(({ anchor }) => anchor.textQuote).filter((quote): quote is string => Boolean(quote)))];
  }

  function savedAreaSession(editor: SavedAreaEditor, edit: SavedEdit): PausedEdit | undefined {
    const previousSelections = savedAreaSelections(editor, edit);
    // Older drafts may have a policy-turn anchor, or only the registered edit rule.
    const segment = editor.selector.split(' > ').at(-1) ?? '';
    // The registered-rule fallback carries only the anchor fields the rule knows; the board fills in the rest.
    const selection = edit.resume?.selection ?? previousSelections.at(-1) ?? {
      artifact: editor.artifact, label: editor.label, section: { kind: 'section', title: editor.label },
      anchor: { cssPath: editor.selector, stableId: segment.startsWith('#') ? segment.slice(1) : null,
        tagName: segment.startsWith('#') ? null : segment.split(':')[0] },
    } as ScreenSelection;
    if (!matchesDesignArea(editor, selection.anchor)) return;
    const view = edit.resume?.view;
    const draft: AreaDraft = { selector: editor.selector, component: editor.component, anchor: selection.anchor, view,
      textQuotes: savedAreaQuotes(previousSelections), patch: edit.preview ?? null, applied: edit.applied ?? null,
      conversation: edit.history?.length ? editor.designRevision : undefined };
    return { draft, editing: { editor, selection: { ...selection, frameId: editor.frameId, view },
      areaMode: edit.resume?.mode === 'manual' ? 'manual' : 'ai', past: [], future: [] } };
  }

  function restoreScreenEdit(frameId: string) {
    const paused = editState.pausedScreenEdits.get(frameId);
    if (paused) return paused.draft;
    if (editState.screenEditing?.editor.frameId === frameId) return;
    const record = work(frameId);
    for (const edit of [record.screenEdit, ...(record.screenEditArchive ?? [])]) {
      if (!edit || !isHtmlAreaPatch(edit.preview)) continue;
      const editor = savedAreaEditor(frameId, edit.designRevision);
      if (!editor || edit.artifact !== editor.artifact) continue;
      const session = savedAreaSession(editor, edit);
      if (!session) continue;
      editState.pausedScreenEdits.set(frameId, session);
      return session.draft;
    }
  }

  function screenEditConversations(frameId?: string) {
    return workspaceState.frameEditors.flatMap(editor => {
      if ((frameId && editor.frameId !== frameId) || !isSavedAreaEditor(editor)) return [];
      const history = screenEditWork(editor)?.history;
      if (!history?.length) return [];
      return [{ id: 'screen-edit:' + editor.designRevision, designRevision: editor.designRevision, frameId: editor.frameId,
        frameTitle: navigationState.frames.get(editor.frameId)?.title ?? editor.frameId, areaLabel: editor.label, history,
        updatedAt: history.at(-1)?.createdAt ?? '' }];
    }).sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
  }

  function openScreenEditConversation(frameId = navigationState.selected, designRevision?: string) {
    if (activity.busy || !frameId) return false;
    const paused = pausedFor(frameId);
    const revision = designRevision ?? paused?.draft.conversation ?? screenEditConversations(frameId)[0]?.designRevision;
    const editor = savedAreaEditor(frameId, revision);
    const edit = editor && screenEditWork(editor);
    if (!editor || !edit?.history.length) return false;
    if (editState.screenEditing?.editor === editor && editState.screenEditing.selected) {
      editState.screenEditing.areaMode = 'ai';
      navigationCommands.openTab('ai');
      return true;
    }
    const session = paused?.editing.editor.designRevision === revision ? paused : savedAreaSession(editor, edit);
    if (!session) return false;
    if (editState.screenEditing) exitScreenEdit(true, false);
    if (frameId !== navigationState.selected) {
      boardAction('workspace:show-screen', { id: frameId });
      navigationCommands.select(frameId);
    }
    editState.pausedScreenEdits.set(frameId, session);
    clearAreaSelection();
    startScreenEdit(session.editing.selection, editor, 'ai', { resume: session, fromConversation: true });
    return true;
  }

  async function rememberScreenEdit(editing: ScreenEditing) {
    const { editor, selection } = editing;
    const saved = screenEditWork(editor);
    if (!saved?.preview || !selection) return;
    if (saved.resume?.mode === editing.areaMode && saved.resume.selection.anchor.cssPath === selection.anchor.cssPath &&
        JSON.stringify(saved.resume.view) === JSON.stringify(selection.view)) return;
    const { htmlContext, ...screenSelection } = selection;
    workspaceState.state = await request<Workspace>('/api/screen-edit', {
      frameId: editor.frameId, artifact: editor.artifact, designRevision: editor.designRevision, action: 'remember',
      screenSelection, view: selection.view, areaMode: editing.areaMode,
    });
  }

  function exitScreenEdit(closeFrame: boolean, redraw = true, pause = true) {
    if (!editState.screenEditing) return;
    const editing = editState.screenEditing;
    const frameId = editing.editor.frameId;
    if (conversationActive()) conversationsCommands.saveHistoryPosition();
    const draft = pause ? pauseScreenEdit(editing) : pausedFor(frameId)?.draft;
    editState.screenEditing = undefined;
    editState.openingAreaRequest = undefined;
    const url = canvasHistory.currentUrl();
    if (url.searchParams.get('conversation') === 'screen-edit:' + editing.editor.designRevision) {
      url.searchParams.delete('conversation');
      url.searchParams.delete('panel');
      canvasHistory.replace(url);
    }
    workspaceRoot().removeAttribute('data-screen-edit');
    if (closeFrame) {
      boardAction('workspace:edit-close', { draft, applied: screenEditWork(editing.editor)?.applied ?? null });
      editState.areaPicking = false;
    } else if (draft) boardAction('workspace:store-area-draft', { frameId, draft });
    composerCommands.loadComposer();
    if (redraw && conversationActive()) navigationCommands.openTab(closeFrame && editing.verifiesPreview ? 'screen' : 'ai', false);
    if (editing.direct && !activity.busy) void shellCommands.perform('', async () => {
      await stageDirectEdit(editing);
      if (draft && pausedFor(frameId)?.editing === editing) {
        draft.patch = visibleDraft(editing);
        boardAction('workspace:store-area-draft', { frameId, draft });
      }
    });
  }

  function startScreenEdit(area?: AreaSelection, editor: FrameEditor | null | undefined = workspaceState.frameEditor, areaMode: AreaMode = 'ai',
    { preselect = Boolean(area), resume, fromConversation = false }: StartOptions = {}): void {
    if (activity.busy) return;
    if (editState.screenEditing && !area) return exitScreenEdit(true);
    if (!editor || navigationState.selected !== editor.frameId) return;
    if (area && editState.screenEditing?.selected && editState.screenEditing.editor.designRevision === editor.designRevision &&
        editState.screenEditing.selection === area) {
      editState.screenEditing.areaMode = areaMode;
      navigationCommands.openTab('ai');
      return;
    }
    if (conversationActive()) conversationsCommands.saveHistoryPosition();
    navigationState.target = navigationState.selected;
    policyState.reviewFrame = undefined;
    editState.screenEditing = { editor, selected: false, original: false, selection: area, areaMode, fromConversation,
      past: resume?.editing.past ?? [], future: resume?.editing.future ?? [], direct: resume?.editing.direct,
      noNewVisiblePreview: resume?.editing.noNewVisiblePreview };
    previewState.designPreviewRevision = editor.designRevision;
    workspaceRoot().setAttribute('data-screen-edit', '');
    composerCommands.loadComposer();
    navigationCommands.openTab('ai');
    boardAction('workspace:edit-open', { frameId: editor.frameId,
      designRevision: editor.designRevision, preselected: preselect ? editor.domId ?? editor.component : undefined,
      selector: editor.property === 'html-area' ? editor.selector : undefined, resume: resume?.draft });
  }

  function areaForDialogue(frameId: string | undefined): DialogueArea | undefined {
    if (editState.screenEditing) return editState.screenEditing.selection;
    return conversationState.dialogueArea?.frameId === frameId ? conversationState.dialogueArea : undefined;
  }

  function areaDraftKey(area: Pick<DialogueArea, 'frameId' | 'anchor'>) {
    return JSON.stringify([conversationsCommands.conversationKey(area.frameId, false), area.anchor.cssPath]);
  }

  function areaEditor(area: AreaSelection | undefined) {
    return area && workspaceState.frameEditors.find(editor => editor.frameId === area.frameId &&
      (editor.property === 'html-area') === Boolean(area.htmlContext) && matchesDesignArea(editor, area.anchor));
  }

  function positionAreaComposer() {
    const { clientWidth: width, clientHeight: height } = board;
    const x = editState.areaPoint?.x ?? NaN;
    const y = editState.areaPoint?.y ?? NaN;
    const anchorVisible = x >= 0 && x <= width && y >= 0 && y <= height;
    // The on-screen keyboard can shrink the board past the selected area.
    areaComposer.hidden = !editState.areaComposerOpen || (!anchorVisible && !areaComposer.matches(':focus-within'));
    if (areaComposer.hidden) return;
    const padding = 8;
    const gap = 12;
    const { offsetWidth, offsetHeight } = areaComposer;
    const preferredLeft = x + gap + offsetWidth + padding <= width ? x + gap : x - gap - offsetWidth;
    const left = Math.max(padding, Math.min(preferredLeft, width - offsetWidth - padding));
    const modes = el('html-screen-modes');
    const overlapsModes = !modes.hidden && left < modes.offsetLeft + modes.offsetWidth && left + offsetWidth > modes.offsetLeft;
    const aboveModes = modes.offsetTop - gap;
    const bottomLimit = overlapsModes && aboveModes >= offsetHeight + padding ? aboveModes : height - padding;
    let top = y + gap + offsetHeight <= bottomLimit ? y + gap : y - gap - offsetHeight;
    const region = editState.areaPoint?.region;
    if (narrow.matches && region) {
      const below = region.bottom + gap;
      const above = region.top - gap - offsetHeight;
      const phoneNavigationHeight = 64;
      if (below + offsetHeight <= Math.min(bottomLimit, height - phoneNavigationHeight)) top = below;
      else if (above >= padding) top = above;
      else if (below + offsetHeight <= bottomLimit) top = below;
    }
    areaComposer.style.left = left + 'px';
    areaComposer.style.top = Math.max(padding, Math.min(top, bottomLimit - offsetHeight)) + 'px';
  }

  function renderAreaContext() {
    const attached = conversationActive() ? areaForDialogue(dialogueTarget()) : undefined;
    const visible = editState.selectedArea?.frameId === navigationState.selected ? editState.selectedArea : undefined;
    const editor = areaEditor(visible);
    const html = visible?.htmlContext;
    const canEdit = Boolean(html || editor);
    const property = html ? undefined : editor?.property;
    renderAreaProgress();
    const locked = activity.busy || Boolean(editState.openingAreaRequest);
    selectionView.set({
      label: visible?.label ?? '',
      property: property ? designPropertyLabel(property) : '',
      canEdit,
      canDirectEdit: Boolean(html),
      canSelectParent: Boolean(html?.hasParent),
      locked,
      ready: Boolean(conversationState.selectedModel),
      canSend: Boolean(visible && conversationState.selectedModel && !locked && areaMessage.value.trim()),
      attachedLabel: attached && (attached.label ?? ''),
      clearAttached: !editState.screenEditing,
    });
    positionAreaComposer();
  }

  function renderAreaProgress() {
    const pending = conversationState.dialoguePending?.intent === 'design' ? conversationState.dialoguePending : undefined;
    const area: DialogueArea | undefined = pending?.area ?? editState.openingAreaRequest?.area ?? preparingArea;
    const status = area?.frameId === navigationState.selected && area
      ? pending?.cancelling ? '시안 생성을 중지하는 중…' : pending ? 'AI가 시안을 만드는 중…' : '선택한 영역을 준비하는 중…'
      : '';
    const current = area && status ? { frameId: area.frameId, selector: area.anchor.cssPath, status } : undefined;
    if (shownAreaProgress?.frameId !== current?.frameId || shownAreaProgress?.selector !== current?.selector ||
        shownAreaProgress?.status !== current?.status) {
      if (shownAreaProgress && shownAreaProgress.frameId !== current?.frameId) {
        boardAction('workspace:area-progress', { frameId: shownAreaProgress.frameId });
      }
      if (current) boardAction('workspace:area-progress', current);
      shownAreaProgress = current;
      selectionView.set({ progress: area && current ? area.label + ' · ' + status : '' });
    }
  }

  async function bindAreaEditor(area: AreaSelection) {
    const existing = areaEditor(area);
    if (existing) return existing;
    const { htmlContext, ...screenSelection } = area;
    const result = await request<{ state: Workspace; editor: FrameEditor }>('/api/screen-edit/area', {
      frameId: area.frameId, screenSelection, mode: 'html',
    });
    workspaceState.state = result.state;
    if (!workspaceState.frameEditors.some(item => item.designRevision === result.editor.designRevision)) workspaceState.frameEditors.push(result.editor);
    return result.editor;
  }

  async function inspectHtmlArea(area: AreaSelection,
    { mode = editState.screenEditing?.areaMode ?? 'manual', importedDraft, focusManual = false }: InspectOptions = {}) {
    if (activity.busy) return;
    if (!focusManual) {
      editState.areaComposerOpen = false;
      renderAreaContext();
    }
    // Assigned inside the callback below; the cast stops control-flow narrowing from fixing it at `undefined`.
    let editor = undefined as FrameEditor | undefined;
    await shellCommands.perform('', async () => {
      await stageDirectEdit();
      editor = await bindAreaEditor(area);
    });
    if (!editor || area !== editState.selectedArea || navigationState.selected !== area.frameId) return;
    editState.areaComposerOpen = false;
    startScreenEdit(area, editor, mode);
    if (focusManual) toolbar.focusManual();
    if (importedDraft) {
      const message = messageField();
      const text = message.value && message.value !== importedDraft
        ? message.value + '\n\n' + importedDraft : importedDraft;
      if (text.length <= message.maxLength) {
        message.value = text;
        message.dispatchEvent(new Event('input', { bubbles: true }));
        areaDrafts.delete(areaDraftKey(area));
      }
    }
  }

  const boardMessages = {
    'board:area-mode'(item: { frameId: string; active?: unknown; open?: unknown }) {
      if (item.frameId !== navigationState.selected) return;
      const frame = item.open === true ? item.frameId : undefined;
      const active = Boolean(frame && item.active === true);
      if (editState.htmlPreviewFrame === frame && editState.areaPicking === active) return;
      editState.htmlPreviewFrame = frame;
      editState.areaPicking = active;
      shellCommands.renderWork();
    },
    'board:area'(item: BoardAreaItem) {
      if (item.frameId !== navigationState.selected || !item.anchor?.cssPath || !item.section ||
          typeof item.label !== 'string' || !isPoint(item.point) ||
          editState.openingAreaRequest || preparingArea || (item.inspectHtml && activity.busy)) return;
      if (item.reviewImportId && item.reviewImportId !== bridgeState.pendingBridgeReview?.reviewImportId) return;
      // Frames and the project are loaded before the board can post a selection, so the artifact is known here.
      const area: AreaSelection = { frameId: item.frameId, label: item.label, anchor: item.anchor, section: item.section,
        artifact: (navigationState.frames.get(item.frameId)?.artifact ?? workspaceState.project?.artifact) as string };
      editState.selectedArea = area;
      if (navigationState.frames.get(item.frameId)?.html && item.htmlContext) {
        area.htmlContext = item.htmlContext;
        area.view = item.view;
      }
      editState.areaPoint = item.point;
      editState.areaComposerOpen = true;
      const draftKey = areaDraftKey(area);
      let draft = areaDrafts.get(draftKey) ?? '';
      const pendingReview = bridgeState.pendingBridgeReview;
      const fromBridge = pendingReview?.frameId === item.frameId && pendingReview.reviewImportId === item.reviewImportId;
      if (fromBridge) {
        const imported = pendingReview.text;
        bridgeState.pendingBridgeReview = undefined;
        const combined = draft && draft !== imported ? draft + '\n\n' + imported : imported;
        if (combined.length <= areaMessage.maxLength) {
          draft = combined;
          areaDrafts.set(draftKey, draft);
          notice('');
        } else notice('기존 수정 요청과 가져온 코멘트를 합치면 3,500자를 넘습니다.', true);
      }
      areaMessage.value = draft;
      if ((item.inspectHtml || fromBridge) && area.htmlContext) {
        void inspectHtmlArea(area, fromBridge ? { mode: 'ai', importedDraft: draft } : undefined);
        return;
      }
      renderAreaContext();
      if (!areaComposer.hidden && !coarsePointer()) areaMessage.focus({ preventScroll: true });
    },
    'board:review-import-miss'(item: { frameId: string; reviewImportId?: number }) {
      const pendingReview = bridgeState.pendingBridgeReview;
      if (pendingReview?.frameId === item.frameId && pendingReview.reviewImportId === item.reviewImportId) {
        pendingReview.reviewImportId = undefined;
        notice('원래 요소를 확정할 수 없습니다. 수정할 요소를 직접 선택하세요.', false, true);
      }
    },
    'board:area-position'(item: { frameId: string; point?: BoardPoint }) {
      if (item.frameId === editState.selectedArea?.frameId && isPoint(item.point)) {
        editState.areaPoint = item.point;
        positionAreaComposer();
      }
    },
    'board:area-closed'(item: { frameId: string }) {
      if (item.frameId === editState.selectedArea?.frameId) {
        editState.selectedArea = undefined;
        editState.areaComposerOpen = false;
        renderAreaContext();
      }
    },
    'board:edit-selected'(item: EditItem & { frameId: string; verifiesPreview?: boolean;
      area?: { htmlContext?: HtmlContext; view?: AreaViewControl[] } }) {
      const editing = editState.screenEditing;
      if (editing && item.designRevision && item.designRevision === editing.editor.designRevision &&
          item.component === editing.editor.component) {
        editing.selected = true;
        editing.verifiesPreview = item.verifiesPreview === true;
        if (item.area?.htmlContext && editing.selection) {
          editing.selection = { ...editing.selection, htmlContext: item.area.htmlContext,
            view: item.area.view ?? editing.selection.view };
        }
        editState.pausedScreenEdits.delete(item.frameId);
        if (areaEditor(editState.selectedArea) === editing.editor) editing.selection ??= editState.selectedArea;
        const areaRequest = editState.openingAreaRequest;
        editState.openingAreaRequest = undefined;
        if (areaRequest) composerCommands.sendDialogue('design', areaRequest);
        composerCommands.renderComposer();
        if (!areaRequest && editState.screenEditing?.areaMode === 'ai' && !coarsePointer()) {
          messageField().focus({ preventScroll: true });
        }
      }
    },
    'board:edit-resize'(item: EditItem & { width?: unknown; height?: unknown }) {
      const { width, height } = item;
      if (editState.screenEditing && editState.screenEditing.editor.designRevision === item.designRevision && editState.screenEditing.resizable &&
          isSize(width) && isSize(height)) {
        changeAreaGeometry({ width: width + 'px', height: height + 'px' });
      }
    },
    'board:edit-move'(item: EditItem & { translate?: unknown }) {
      if (editState.screenEditing && editState.screenEditing.editor.designRevision === item.designRevision && editState.screenEditing.resizable &&
          typeof item.translate === 'string' && CSS.supports('translate', item.translate)) {
        changeAreaGeometry({ translate: item.translate });
      }
    },
    'board:edit-order'(item: EditItem & { childOrder?: unknown }) {
      const editing = editState.screenEditing;
      if (editing && editing.editor.designRevision === item.designRevision &&
          editing.editor.component === item.component && editing.reorderable && isAreaChildOrder(item.childOrder)) {
        const current = areaPatch();
        const patch: HtmlAreaPatch = { styles: {}, ...(isObjectPatch(current) ? current : undefined), childOrder: item.childOrder };
        if (!sameAreaPatch(current, patch)) {
          editing.activeInput = undefined;
          recordAreaStep(editing, current);
          showAreaPatch(editing, patch);
        }
      }
    },
    'board:preview-result'(item: EditItem & { check?: number; changed?: boolean; changedSinceRequest?: boolean }) {
      const editing = editState.screenEditing;
      if (editing && editing.editor.designRevision === item.designRevision &&
          editing.editor.component === item.component && editing.previewCheck && editing.previewCheck.id === item.check) {
        editing.previewCheck.changed = item.changed;
        editing.verifiedPatch = item.changed ? editing.previewCheck.patch : undefined;
        if (editing.previewCheck.comparePrevious) {
          editing.noNewVisiblePreview = item.changedSinceRequest === false ? editing.displayed : undefined;
        }
        renderScreenEdit();
      }
    },
    'board:edit-metrics'(item: EditItem & { metrics?: AreaMetrics; measurement?: number }) {
      if (editState.screenEditing && editState.screenEditing.editor.designRevision === item.designRevision &&
          editState.screenEditing.editor.component === item.component && hasComputed(item.metrics)) {
        if (typeof item.measurement === 'number') {
          finishMeasurement?.(item.measurement, item.metrics);
          return;
        }
        editState.screenEditing.metrics = item.metrics;
        renderManualEdit(areaPatch());
      }
    },
    'board:edit-closed'(item: EditItem & { switchingScreen?: boolean }) {
      if (item.designRevision && item.designRevision === editState.screenEditing?.editor.designRevision) {
        if (item.switchingScreen && !editState.screenEditing.verifiesPreview &&
            screenEditWork()?.history.some(message => message.policyRequest)) {
          editState.screenEditing.selected = false;
          composerCommands.renderComposer();
        } else exitScreenEdit(false);
      }
    },
    'board:edit-close-requested'(item: EditItem) {
      if (item.designRevision === editState.screenEditing?.editor.designRevision && !activity.busy) el('edit-screen').click();
    },
    'board:open-draft-conversation'(item: { frameId: string; designRevision?: string }) {
      if (item.frameId === navigationState.selected) openScreenEditConversation(item.frameId, item.designRevision);
    },
    'board:edit-unavailable'(item: EditItem) {
      if (item.designRevision && item.designRevision === editState.screenEditing?.editor.designRevision) {
        const request = editState.openingAreaRequest;
        const editing = editState.screenEditing;
        const { editor } = editing;
        const paused = pausedFor(editor.frameId);
        const resuming = paused?.editing.editor.designRevision === item.designRevision;
        if (editing.fromConversation) {
          editing.unavailable = true;
          boardAction('workspace:edit-close', { draft: paused?.draft, applied: screenEditWork(editor)?.applied ?? null });
          composerCommands.renderComposer();
          return;
        }
        if (editor.property === 'html-area') exitScreenEdit(true, true, false);
        if (request) areaDrafts.set(areaDraftKey(request.area), request.text);
        notice(resuming ? '편집하던 영역이 현재 화면에 없습니다. 해당 영역을 연 뒤 다시 이어가세요.'
          : '선택한 영역이 바뀌었습니다. 화면에서 수정할 영역을 다시 선택하세요.', true);
      }
    },
  };

  function clearAreaSelection() {
    if (conversationState.dialogueArea === editState.selectedArea) conversationState.dialogueArea = undefined;
    editState.selectedArea = undefined;
    editState.areaComposerOpen = false;
    boardAction('workspace:area-clear');
    renderAreaContext();
  }

  function resumeScreenEdit(editor: FrameEditor | undefined = pausedFor(navigationState.selected)?.editing.editor) {
    const paused = pausedFor(navigationState.selected);
    if (!paused || !editor || paused.editing.editor.designRevision !== editor.designRevision || activity.busy) return false;
    if (editor.artifact !== (navigationState.selected === undefined ? undefined : navigationState.frames.get(navigationState.selected)?.artifact)) return false;
    clearAreaSelection();
    startScreenEdit(paused.editing.selection, editor, paused.editing.areaMode, { resume: paused });
    return true;
  }

  function mount() {
    const openHtmlMode = (inspect: boolean) => {
      if (!inspect) clearAreaSelection();
      boardAction('workspace:html-open', { id: navigationState.selected, inspect });
    };
    el('html-mode-view').addEventListener('click', () => openHtmlMode(false));
    el('html-mode-inspect').addEventListener('click', () => openHtmlMode(true));
    el('html-screen-modes').addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.isComposing || !editState.areaPicking) return;
      event.preventDefault();
      if (editState.areaComposerOpen) clearAreaSelection();
      else {
        openHtmlMode(false);
        el('html-mode-view').focus({ preventScroll: true });
      }
    });
    // Delegated listeners on the manual fields: targets are the inputs, selects, textarea and buttons the React view renders.
    manualFields.addEventListener('input', event => previewAreaInput(event.target as AreaField));

    manualFields.addEventListener('focusout', event => finishAreaInput(event.target as AreaField));

    manualFields.addEventListener('change', event => {
      const field = event.target as AreaField;
      if (field.matches('input[type="number"], input[type="color"], textarea')) {
        finishAreaInput(field);
        return;
      }
      if (field.id === 'area-edit-wrap') return changeAreaPreview({ 'flex-wrap': field.checked ? 'wrap' : 'nowrap' });
      if (field.id === 'area-edit-border-style' && field.value) {
        const values: Record<string, string> = { 'border-style': field.value };
        const width = patchStyles(areaPatch())?.['border-width'];
        const current = editState.screenEditing?.metrics?.computed ?? editState.screenEditing?.selection?.htmlContext?.computed;
        if (field.value !== 'none' && current?.['border-top-width'] === '0px' && (!width || width === '0px')) values['border-width'] = '1px';
        return changeAreaPreview(values);
      }
      if (field.dataset.style && field.value) return changeAreaPreview({ [field.dataset.style]: field.value });
      if (field.dataset.token && field.value) return changeAreaPreview({ [field.dataset.token]: 'var(' + field.value + ')' });
      if (field.dataset.axis) {
        const property = field.dataset.axis;
        const px = manualFields.querySelector<HTMLInputElement>('#area-edit-' + property + '-px')!.valueAsNumber || 1;
        const value = field.value === 'fixed' ? editStyleValue(property, px) : field.value;
        if (value) changeAreaGeometry({ [property]: value });
      }
    });

    manualFields.querySelector('#area-edit-direction')!.addEventListener('click', event => {
      const button = (event.target as Element).closest<HTMLButtonElement>('button[data-style]');
      if (button?.dataset.style !== undefined) changeAreaPreview({ [button.dataset.style]: button.value });
    });

    manualFields.querySelector('#area-edit-enable')!.addEventListener('click', () => changeAreaPreview({ display: 'flex', 'flex-direction': 'column' }));

    el('edit-screen').addEventListener('click', async () => {
      if (!navigationState.frames.get(navigationState.selected ?? '')?.html) return startScreenEdit();
      if (editState.screenEditing && editState.screenEditing.editor.frameId === navigationState.selected) {
        const editing = editState.screenEditing;
        if (editing.direct) await shellCommands.perform('', () => stageDirectEdit(editing));
        else if (editing.verifiesPreview && screenEditWork(editing.editor)?.preview) {
          await shellCommands.perform('', () => rememberScreenEdit(editing));
        }
        if (!editing.direct && editState.screenEditing === editing) exitScreenEdit(true);
        return;
      }
      if (editState.screenEditing) exitScreenEdit(false);
      openHtmlMode(!editState.areaPicking);
    });

    el('resume-screen-edit').addEventListener('click', () => resumeScreenEdit());

  }

  async function submitAreaRequest(question: boolean) {
    const area = editState.selectedArea;
    if (!area || area.frameId !== navigationState.selected || !selectionView.canSend()) return;
    const areaRequest = { area, text: areaMessage.value };
    const registeredEditor = areaEditor(area);
    if (!question && (registeredEditor || area.htmlContext)) {
      preparingArea = area;
      try {
        // Assigned inside the callback below; the cast stops control-flow narrowing from fixing it at `undefined`.
        let editor = undefined as FrameEditor | undefined;
        await shellCommands.perform('', async () => {
          await stageDirectEdit();
          editor = registeredEditor ?? await bindAreaEditor(area);
        });
        if (!editor || area !== editState.selectedArea || area.frameId !== navigationState.selected) return;
        editState.areaComposerOpen = false;
        startScreenEdit(area, editor);
        if (editState.screenEditing?.selected) composerCommands.sendDialogue('design', areaRequest);
        else editState.openingAreaRequest = areaRequest;
      } finally {
        preparingArea = undefined;
        composerCommands.renderComposer();
      }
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
  }

  function updateAreaDraft() {
    if (editState.selectedArea) {
      const key = areaDraftKey(editState.selectedArea);
      if (areaMessage.value) areaDrafts.set(key, areaMessage.value);
      else areaDrafts.delete(key);
    }
    renderAreaContext();
  }

  function detachArea() {
    if (conversationState.dialogueArea === editState.selectedArea) {
      editState.selectedArea = undefined;
      editState.areaComposerOpen = false;
      boardAction('workspace:area-clear');
    }
    conversationState.dialogueArea = undefined;
    renderAreaContext();
    messageField().focus({ preventScroll: true });
  }

  function runEditAction(action: ScreenAreaAction) {
    if (action === 'view-html') return el('edit-screen').click();
    if (action === 'reopen') {
      return openScreenEditConversation(editState.screenEditing?.editor.frameId, editState.screenEditing?.editor.designRevision);
    }
    if (action === 'compare') {
      if (!editState.screenEditing?.selected) return;
      editState.screenEditing.original = !editState.screenEditing.original;
      return composerCommands.renderComposer();
    }
    {
      if (!editState.screenEditing?.selected) return;
      const editing = editState.screenEditing;
      const { editor } = editing;
      const payload = { frameId: editor.frameId, artifact: editor.artifact, designRevision: editor.designRevision, action };
      const refresh = (result: Workspace) => {
        workspaceState.state = result;
        editing.direct = undefined;
        editing.past.length = editing.future.length = 0;
        editing.original = false;
      };
      if (action === 'discard') {
        if (screenEditWork()?.preview) void shellCommands.perform('', async () => refresh(await request<Workspace>('/api/screen-edit', payload)));
        else refresh(workspaceState.state);
        renderScreenEdit();
      } else void creationCommands.reviewCanvasChange('/api/screen-edit', payload, refresh, undefined,
        action === 'apply' ? () => stageDirectEdit(editing) : undefined);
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
    measureEditingArea,
    recordAreaStep,
    renderAreaContext,
    renderScreenEdit,
    resumeScreenEdit,
    restoreScreenEdit,
    screenEditConversations,
    openScreenEditConversation,
    sameAreaPatch,
    screenEditWork,
    stageDirectEdit,
    startScreenEdit,
  };
}
