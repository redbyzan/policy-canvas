import {
  boardAction,
  conversationActive,
  conversationLibrary,
  notice,
  ui,
  work,
} from './canvas-context.js';
import { activity, navigationState, workspaceState } from './canvas-state.js';

export function createShell({
  areaCommands,
  composerCommands,
  conversationsCommands,
  creationCommands,
  deliveryCommands,
  navigationCommands,
  policyCommands,
  previewCommands,
  reviewCommands,
  testsCommands,
  workflowCommands,
}) {
  function renderFrame() {
    const frame = navigationState.frames.get(navigationState.selected);
    if (!frame) return;
    navigationCommands.updatePanelHeading();
    ui['screen-notes'].textContent = frame.notes;
    ui['screen-size'].textContent = frame.gap ? '화면 캡처 없음 · ' + frame.gap : frame.width + ' × ' + frame.height;
    ui['screen-version'].textContent = (frame.commit || workspaceState.project.commit).slice(0, 9);
    ui['screen-design-system'].textContent = workspaceState.projectDesign ? workspaceState.projectDesign.label + ' · ' + workspaceState.projectDesign.version : '연결된 디자인 시스템 없음';
    const designFrames = (frame.designRefs ?? []).map(id => navigationState.frames.get(id)).filter(Boolean);
    ui['design-links'].hidden = !designFrames.length;
    ui['design-link-list'].replaceChildren(...designFrames.map(design => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = design.title;
      button.addEventListener('click', () => boardAction('workspace:show-screen', { id: design.id }));
      return button;
    }));
    ui.scenario.replaceChildren(...previewCommands.prototypeScenarios().map(item => new Option(item.title, item.id)));
    previewCommands.renderPm();
    if (conversationActive()) conversationsCommands.renderHistory();
    renderWork();
  }

  function renderWork() {
    creationCommands.renderCreationControls();
    ui['screen-overview'].hidden = !navigationState.selected;
    ui['properties-toggle'].disabled = !navigationState.selected;
    policyCommands.renderPolicyOverview();
    areaCommands.renderEditButton();
    policyCommands.renderPolicyEditorState();
    composerCommands.renderContext();
    if (navigationState.tab === 'policy') policyCommands.renderPolicy();
    previewCommands.renderPrototype();
    if (navigationState.tab === 'screen') testsCommands.renderOverview();
    composerCommands.renderComposer();
    workflowCommands.renderWorkflowDialog();
    policyCommands.syncPolicyDraft();
    reviewCommands.renderReviewStatus();
    deliveryCommands.renderRequestButton();
    renderSpecifications();
    policyCommands.updateBoardTags();
  }

  function renderSpecifications() {
    const draft = work().draft;
    ui['spec-components'].replaceChildren();
    const specifications = new Map((workspaceState.project?.components ?? []).filter(entry => entry.frames.includes(navigationState.selected))
      .map(entry => [entry.title, entry.catalog]));
    if (navigationState.frames.get(navigationState.selected)?.component) specifications.set('제품 컴포넌트', navigationState.frames.get(navigationState.selected).component);
    if (draft?.manifest?.token) {
      if (![...specifications.values()].includes(draft.manifest.component)) specifications.set('공용 컴포넌트', draft.manifest.component);
      specifications.set('디자인 기준', draft.manifest.token);
    }
    ui.components.hidden = !specifications.size;
    for (const [label, value] of specifications) {
      const row = document.createElement('div');
      const key = document.createElement('dt');
      const detail = document.createElement('dd');
      key.textContent = label;
      detail.textContent = value;
      row.append(key, detail);
      ui['spec-components'].append(row);
    }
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
