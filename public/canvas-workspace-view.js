import {
  boardAction,
  conversationActive,
  conversationLibrary,
  notice,
  policyTarget,
  projectPath,
  ui,
  work,
} from './canvas-context.js';
import { activity, editState, navigationState, policyState, workspaceState } from './canvas-state.js';

export function createShell({
  composerCommands,
  conversationsCommands,
  creationCommands,
  navigationCommands,
  policyCommands,
  previewCommands,
  reviewCommands,
  summary,
  testsCommands,
  workflowCommands,
}) {
  function renderFrame() {
    const frame = navigationState.frames.get(navigationState.selected);
    if (!frame) return;
    navigationCommands.updatePanelHeading();
    summary.setScreen({
      notes: frame.notes,
      size: frame.gap ? '화면 캡처 없음 · ' + frame.gap : frame.width + ' × ' + frame.height,
      version: (frame.commit || workspaceState.project.commit).slice(0, 9),
      designSystem: workspaceState.projectDesign ? workspaceState.projectDesign.label + ' · ' + workspaceState.projectDesign.version : '연결된 디자인 시스템 없음',
      sources: (frame.sources ?? []).map(source => source.path),
      designScreens: (frame.designRefs ?? []).map(id => navigationState.frames.get(id)).filter(Boolean)
        .map(design => ({ id: design.id, title: design.title })),
    });
    ui.scenario.replaceChildren(...previewCommands.prototypeScenarios().map(item => new Option(item.title, item.id)));
    previewCommands.renderPm();
    if (conversationActive()) conversationsCommands.renderHistory();
    renderWork();
  }

  function renderWork() {
    creationCommands.renderCreationControls();
    const id = policyTarget();
    const frame = navigationState.frames.get(id);
    const record = work();
    const draft = record.draft;
    const valid = policyCommands.currentDraft();
    const editing = Boolean(frame && policyState.editingFrame === id);
    const confirmed = policyCommands.approved();
    const rejected = policyCommands.declined();
    const selectedWork = work(navigationState.selected);
    const selectedRules = policyCommands.framePolicies(navigationState.selected);
    const accepted = policyCommands.activePolicy(navigationState.selected);
    const policyCount = selectedRules.length + Number(Boolean(accepted));
    ui['screen-overview'].hidden = !navigationState.selected;
    navigationCommands.setReviewDisabled(!navigationState.selected);
    summary.setPolicy({
      status: policyCount ? policyCount + '개 연결' : selectedWork.draft ? '초안' : '미연결',
      available: Boolean(policyCount),
      summary: accepted?.title ?? selectedRules[0]?.title ?? selectedWork.draft?.title ??
        '이 화면에 적용할 정책을 작성하거나 기존 정책을 연결합니다.',
      action: policyCount ? '정책 보기' : selectedWork.draft ? '정책 초안 보기' : '이 화면의 정책 만들기',
    });
    const html = navigationState.frames.get(navigationState.selected)?.html;
    ui['edit-screen'].hidden = !html && (!workspaceState.frameEditor || navigationState.selected !== workspaceState.frameEditor.frameId);
    const editingSelection = editState.screenEditing?.editor.frameId === navigationState.selected;
    ui['edit-screen'].textContent = html ? editingSelection ? '수정 닫기'
      : editState.areaPicking ? '선택 모드 끝내기' : '수정할 영역 선택' : 'AI로 화면 수정';
    ui['edit-screen'].disabled = activity.busy;
    ui['edit-screen'].setAttribute('aria-pressed', String(editState.areaPicking || editingSelection));
    const paused = editState.pausedScreenEdits.get(navigationState.selected);
    const resume = ui['resume-screen-edit'];
    resume.hidden = !html || editingSelection || !paused;
    resume.title = paused ? paused.editing.selection.label + ' 수정 이어가기' : '';
    resume.disabled = activity.busy;
    ui['review-bridge-import'].hidden = !html;
    ui['review-bridge-import'].disabled = activity.busy || Boolean(editState.openingAreaRequest);
    ui['no-linked-policy'].hidden = Boolean(policyCommands.framePolicies(id).length || policyCommands.activePolicy(id) || record.sourcePolicy || editing || draft || selectedWork.draft);
    policyCommands.policyEditor.setOpen(Boolean(editing));
    policyCommands.policyEditor.setBusy(activity.busy);
    ui['edit-policy-draft'].hidden = !draft?.input || confirmed || editing;
    ui['write-with-ai'].disabled = !frame || activity.busy;
    ui['write-manually'].disabled = !frame || activity.busy;
    composerCommands.renderContext();
    if (navigationState.tab === 'policy') policyCommands.renderPolicy();
    previewCommands.renderPrototype();
    if (navigationState.tab === 'screen') testsCommands.renderProductTestOverview();
    composerCommands.renderComposer();
    workflowCommands.renderWorkflowDialog();
    policyCommands.syncPolicyDraft();
    const staleLink = reviewCommands.changedReviewLink(id);
    ui['read-draft'].hidden = !valid || confirmed || rejected || editing || staleLink;
    ui['read-draft'].disabled = activity.busy;
    ui['draft-policy-title'].textContent = draft?.title ?? '';
    ui['policy-status'].textContent = confirmed ? '승인된 정책' : rejected ? '거절됨' : valid ? '승인 대기 · ' + draft.digest.slice(0, 12) : '화면 버전 변경';
    ui['policy-status'].toggleAttribute('data-approved', confirmed);
    ui.previous.hidden = !record.previous;
    reviewCommands.setInlinePolicy('previous-source', record.previous);
    ui['review-note'].textContent = draft && !valid ? '화면 버전이 변경됐습니다. 현재 정책을 다시 검토해 주세요.' : '';
    ui['policy-link-change'].hidden = !staleLink;
    ui['current-version-link'].hidden = !staleLink || !valid;
    if (staleLink && valid) {
      ui['current-version-link'].href = workflowCommands.workflowDraftLink(id);
      ui['current-version-link'].textContent = '현재 버전 검토 · ' + draft.digest.slice(0, 12);
    }
    const historyLink = ui['review-history'];
    historyLink.hidden = !(record.approved || record.active?.approved || record.approvalHistory?.length);
    historyLink.href = '/p/' + (projectPath.split('/')[2] || 'unad-agent') + '/settings#project-approvals';
    ui['policy-records'].hidden = historyLink.hidden && !confirmed && !record.previous;
    ui['send-development-request'].hidden = !frame;
    ui['send-development-request'].disabled = activity.busy;
    const specifications = new Map((workspaceState.project?.components ?? []).filter(entry => entry.frames.includes(navigationState.selected))
      .map(entry => [entry.title, entry.catalog]));
    if (navigationState.frames.get(navigationState.selected)?.component) specifications.set('제품 컴포넌트', navigationState.frames.get(navigationState.selected).component);
    if (draft?.manifest?.token) {
      if (![...specifications.values()].includes(draft.manifest.component)) specifications.set('공용 컴포넌트', draft.manifest.component);
      specifications.set('디자인 기준', draft.manifest.token);
    }
    summary.setSpecifications([...specifications]);
    boardAction('workspace:state', { tags: Object.fromEntries(Object.entries(workspaceState.state.screens)
      .filter(([, item]) => item.draft || item.links?.length).map(([id, item]) => [id, policyCommands.approved(id) ? '정책 승인' :
        item.active || policyCommands.framePolicies(id).length ? '정책 연결' : '정책 초안'])) });
  }

  async function perform(text, action) {
    if (activity.busy) return;
    activity.busy = true;
    if (conversationLibrary) ui['conversation-library-new'].disabled = true;
    notice(text, false, true);
    renderWork();
    try { await action(); }
    catch (error) { notice(error.message, true); }
    finally {
      activity.busy = false;
      renderWork();
      if (ui['conversation-list'].matches(':popover-open')) conversationsCommands.renderConversationList();
      if (conversationLibrary) {
        conversationsCommands.renderConversationLibraryDetail();
        conversationsCommands.renderConversationLibrary();
      }
      previewCommands.recordReview();
    }
  }

  return { perform, renderFrame, renderWork };
}
