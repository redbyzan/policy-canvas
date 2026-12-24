import { mountWorkspaceShell } from './canvas-react/canvas.js';
import {
  boardAction,
  conversationActive,
  conversationLibrary,
  notice,
  policyTarget,
  projectPath,
  ui,
  work,
  workspace,
} from './canvas-context.js';
import { activity, editState, navigationState, policyState, workspaceState } from './canvas-state.js';
import type { WorkspaceShellView, WorkspaceSummaryFeed } from '@policy-canvas/contracts/canvas';
import type { ScreenWork } from '../workspace.js';

type Draft = NonNullable<ScreenWork['draft']>;
const el = (id: string) => ui[id]!;
export function createWorkspaceShell(): WorkspaceShellView {
  const slots = {
    toolbar: el('workspace-screen-tools-slot'),
    libraryNew: el('workspace-library-new-slot'),
    returnChat: el('workspace-library-return-slot'),
    heading: el('workspace-heading-slot'),
    staleReview: el('workspace-policy-stale-slot'),
    noLinkedPolicy: el('workspace-no-policy-slot'),
    draftHeading: el('workspace-draft-heading-slot'),
    readDraft: el('workspace-read-draft-slot'),
    draftNote: el('workspace-draft-note-slot'),
    records: el('workspace-policy-records-slot'),
    policyActions: el('workspace-policy-actions-slot'),
  };
  const view = mountWorkspaceShell(slots, {
    documentBody: document.body,
    workspace: workspace!,
    inspector: el('inspector'),
    overview: el('screen-overview'),
    draftCard: el('draft-content'),
    panels: {
      screen: el('panel-screen'), policy: el('panel-policy'), prototype: el('panel-prototype'), ai: el('panel-ai'),
    },
  });
  // Register the persistent controls with the existing command and focus handlers
  // before any controller attaches listeners.
  for (const slot of Object.values(slots)) {
    for (const control of slot.querySelectorAll<HTMLElement>('[id]')) ui[control.id] = control;
  }
  return view;
}

type Call<Args extends unknown[] = [], Result = void> = (...args: Args) => Result;
type Options = {
  composerCommands: { renderContext: Call; renderComposer: Call };
  conversationsCommands: { renderHistory: Call; renderConversationList: Call; renderConversationLibraryDetail: Call; renderConversationLibrary: Call };
  creationCommands: { renderCreationControls: Call };
  navigationCommands: { updatePanelHeading: Call; setReviewDisabled: Call<[boolean]> };
  policyCommands: {
    currentDraft: Call<[], unknown>; approved: Call<[(string | undefined)?], boolean>; declined: Call<[], boolean>;
    framePolicies: Call<[string | undefined], { title: string }[]>; activePolicy: Call<[string | undefined], { title: string } | undefined>;
    policyEditor: { setOpen: Call<[boolean]>; setBusy: Call<[boolean]> };
    renderPolicy: Call; syncPolicyDraft: Call;
  };
  previewCommands: { resetScenarios: Call; renderPm: Call; renderPrototype: Call; recordReview: Call };
  reviewCommands: { changedReviewLink: Call<[string | undefined], boolean>; setInlinePolicy: Call<[string, string | undefined]> };
  summary: WorkspaceSummaryFeed;
  view: WorkspaceShellView;
  testsCommands: { renderProductTestOverview: Call };
  workflowCommands: { renderWorkflowDialog: Call; workflowDraftLink: Call<[string], string> };
};

export function createShell({
  composerCommands,
  conversationsCommands,
  creationCommands,
  navigationCommands,
  policyCommands,
  previewCommands,
  reviewCommands,
  summary,
  view,
  testsCommands,
  workflowCommands,
}: Options) {
  function renderFrame() {
    const selected = navigationState.selected;
    const frame = selected === undefined ? undefined : navigationState.frames.get(selected);
    if (!frame) return;
    navigationCommands.updatePanelHeading();
    summary.setScreen({
      notes: frame.notes ?? '',
      size: frame.gap ? '화면 캡처 없음 · ' + frame.gap : frame.width + ' × ' + frame.height,
      version: (frame.commit || workspaceState.project?.commit || '').slice(0, 9),
      designSystem: workspaceState.projectDesign ? workspaceState.projectDesign.label + ' · ' + workspaceState.projectDesign.version : '연결된 디자인 시스템 없음',
      sources: (frame.sources ?? []).map(source => source.path),
      designScreens: (frame.designRefs ?? []).map(id => navigationState.frames.get(id))
        .flatMap(design => design ? [{ id: design.id, title: design.title }] : []),
    });
    previewCommands.resetScenarios();
    previewCommands.renderPm();
    if (conversationActive()) conversationsCommands.renderHistory();
    renderWork();
  }

  function renderWork() {
    creationCommands.renderCreationControls();
    const id = policyTarget();
    const frame = id === undefined ? undefined : navigationState.frames.get(id);
    const record = work();
    const draft: Draft | undefined = record.draft;
    const valid = policyCommands.currentDraft();
    const editing = Boolean(frame && policyState.editingFrame === id);
    const confirmed = policyCommands.approved();
    const rejected = policyCommands.declined();
    const selectedWork = work(navigationState.selected);
    const selectedRules = policyCommands.framePolicies(navigationState.selected);
    const accepted = policyCommands.activePolicy(navigationState.selected);
    const policyCount = selectedRules.length + Number(Boolean(accepted));
    navigationCommands.setReviewDisabled(!navigationState.selected);
    summary.setPolicy({
      status: policyCount ? policyCount + '개 연결' : selectedWork.draft ? '초안' : '미연결',
      available: Boolean(policyCount),
      summary: accepted?.title ?? selectedRules[0]?.title ?? selectedWork.draft?.title ??
        '이 화면에 적용할 정책을 작성하거나 기존 정책을 연결합니다.',
      action: policyCount ? '정책 보기' : selectedWork.draft ? '정책 초안 보기' : '이 화면의 정책 만들기',
    });
    const selectedFrame = navigationState.selected === undefined ? undefined : navigationState.frames.get(navigationState.selected);
    const html = Boolean(selectedFrame?.html);
    const editingSelection = editState.screenEditing?.editor.frameId === navigationState.selected;
    const modeVisible = html && !editingSelection && editState.htmlPreviewFrame === navigationState.selected;
    el('html-screen-modes').hidden = !modeVisible;
    if (modeVisible) {
      el('html-mode-view').setAttribute('aria-pressed', String(!editState.areaPicking));
      el('html-mode-inspect').setAttribute('aria-pressed', String(editState.areaPicking));
      const guide = el('html-screen-mode-guide');
      const guidance = editState.areaPicking
        ? '바꾸고 싶은 곳을 누르면 AI에 요청할 수 있습니다.'
        : '버튼을 누르거나 값을 입력해 보세요.';
      if (guide.textContent !== guidance) guide.textContent = guidance;
    }
    const paused = navigationState.selected === undefined ? undefined
      : editState.pausedScreenEdits.get(navigationState.selected);
    const resumeLabel = paused?.editing.selection?.label;
    const noLinkedPolicyHidden = Boolean(policyCommands.framePolicies(id).length || policyCommands.activePolicy(id) ||
      record.sourcePolicy || editing || draft || selectedWork.draft);
    policyCommands.policyEditor.setOpen(editing);
    policyCommands.policyEditor.setBusy(activity.busy);
    composerCommands.renderContext();
    if (navigationState.tab === 'policy') policyCommands.renderPolicy();
    previewCommands.renderPrototype();
    if (navigationState.tab === 'screen') testsCommands.renderProductTestOverview();
    composerCommands.renderComposer();
    workflowCommands.renderWorkflowDialog();
    policyCommands.syncPolicyDraft();
    const staleLink = reviewCommands.changedReviewLink(id);
    const historyHidden = !(record.approved || record.active?.approved || record.approvalHistory?.length);
    view.setControls({
      overviewHidden: !navigationState.selected,
      screenEdit: {
        hidden: modeVisible || (!html && (!workspaceState.frameEditor || navigationState.selected !== workspaceState.frameEditor.frameId)),
        disabled: activity.busy,
        pressed: editState.areaPicking || editingSelection,
        label: html ? editingSelection ? '수정 닫기'
          : editState.areaPicking ? '선택 모드 끝내기' : '수정할 영역 선택' : 'AI로 화면 수정',
      },
      resumeEdit: { hidden: !html || editingSelection || !paused, disabled: activity.busy,
        title: resumeLabel ? resumeLabel + ' 수정 이어가기' : '' },
      reviewImport: { hidden: !html, disabled: activity.busy || Boolean(editState.openingAreaRequest) },
      noLinkedPolicyHidden,
      draft: {
        title: draft?.title ?? '',
        status: confirmed ? '승인된 정책' : rejected ? '거절됨' : valid ? '승인 대기 · ' + draft!.digest.slice(0, 12) : '화면 버전 변경',
        approved: confirmed,
        readHidden: !valid || confirmed || rejected || editing || staleLink,
        disabled: activity.busy,
        note: draft && !valid ? '화면 버전이 변경됐습니다. 현재 정책을 다시 검토해 주세요.' : '',
      },
      staleReview: {
        hidden: !staleLink,
        current: staleLink && valid && id ? {
          href: workflowCommands.workflowDraftLink(id),
          label: '현재 버전 검토 · ' + draft!.digest.slice(0, 12),
        } : undefined,
      },
      records: {
        hidden: historyHidden && !confirmed && !record.previous,
        previousHidden: !record.previous,
        historyHidden,
        historyHref: '/p/' + (projectPath.split('/')[2] || 'unad-agent') + '/settings#project-approvals',
      },
      policyActions: {
        editHidden: !draft?.input || confirmed || editing,
        writeDisabled: !frame || activity.busy,
        sendHidden: !frame,
        sendDisabled: activity.busy,
      },
    });
    reviewCommands.setInlinePolicy('previous-source', record.previous);
    const specifications = new Map<string, string>((workspaceState.project?.components ?? [])
      .filter(entry => navigationState.selected !== undefined && entry.frames.includes(navigationState.selected))
      .map(entry => [entry.title, entry.catalog]));
    if (selectedFrame?.component) specifications.set('제품 컴포넌트', selectedFrame.component);
    if (draft?.manifest?.token) {
      const shared = draft.manifest.component;
      if (shared && ![...specifications.values()].includes(shared)) specifications.set('공용 컴포넌트', shared);
      specifications.set('디자인 기준', draft.manifest.token);
    }
    summary.setSpecifications([...specifications]);
    boardAction('workspace:state', { tags: Object.fromEntries(Object.entries(workspaceState.state.screens)
      .filter(([, item]) => item.draft || item.links?.length).map(([id, item]) => [id, policyCommands.approved(id) ? '정책 승인' :
        item.active || policyCommands.framePolicies(id).length ? '정책 연결' : '정책 초안'])) });
  }

  async function perform(text: string, action: () => Promise<void>) {
    if (activity.busy) return;
    activity.busy = true;
    if (conversationLibrary) view.setLibraryNewDisabled(true);
    notice(text, false, true);
    renderWork();
    try { await action(); }
    catch (error) { notice(error instanceof Error ? error.message : String(error), true); }
    finally {
      activity.busy = false;
      renderWork();
      if (el('conversation-list').matches(':popover-open')) conversationsCommands.renderConversationList();
      if (conversationLibrary) {
        conversationsCommands.renderConversationLibraryDetail();
        conversationsCommands.renderConversationLibrary();
      }
      previewCommands.recordReview();
    }
  }

  return { perform, renderFrame, renderWork };
}
