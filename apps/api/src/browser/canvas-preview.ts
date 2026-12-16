import { boardAction, formatReviewTime, notice, projectUrl, request, ui, work } from './canvas-context.js';
import { activity, editState, navigationState, previewState, workspaceState, type FrameEditor, type PrototypeRun } from './canvas-state.js';
import { designBaselineValue, designPropertyLabel } from './composer-edit.mjs';
import { reviewPrototypeUrl } from './review-prototype.mjs';

import type { PmMode, PmStep, PmVersion, WorkflowPrototypeView } from '../../../../lib/canvas-preview.mjs';
import type { Conversation, ScreenWork, Workspace } from '../workspace.js';

type SelectedFrame = string | undefined;
type ScreenEdit = NonNullable<ScreenWork['screenEdit']>;

type Options = {
  areaCommands: {
    screenEditWork: (editor: FrameEditor) => ScreenEdit | undefined;
    editPreviewState: (edit: ScreenEdit | undefined) => string;
    resumeScreenEdit: (editor: FrameEditor) => boolean;
    startScreenEdit: (area: undefined, editor: FrameEditor, mode: 'ai', options: { preselect: boolean }) => void;
    screenEditConversations: (frameId: SelectedFrame) => { designRevision: string }[];
  };
  deliveryCommands: { openHandoffReview: (trigger: HTMLButtonElement) => void };
  navigationCommands: {
    openTab: (tab: 'prototype') => void;
    setScreenTabLabel: (label: string) => void;
    setProperties: (open: boolean) => void;
  };
  policyCommands: {
    openPolicyAction: () => void;
    setPolicy: (id: string) => void;
    currentDraft: (frameId: SelectedFrame) => boolean;
    approved: (frameId: SelectedFrame) => boolean;
  };
  reviewCommands: { changedReviewLink: (frameId: SelectedFrame) => boolean };
  shellCommands: { perform: (message: string, action: () => Promise<void>) => Promise<void> };
  workflowCommands: {
    openSelectedPrototype: () => void;
    workflowForScreen: (frameId: SelectedFrame) => Conversation | undefined;
    renderWorkflowPrototypePanel: (entry: Conversation | undefined) => WorkflowPrototypeView | undefined;
    workflowPrototypeStatus: (entry: Conversation | undefined) => string;
  };
  views: Pick<typeof import('../../../../lib/canvas-preview.mjs'), 'mountPmReview' | 'mountPreviewOverview' | 'mountPrototypePanel'>;
};

export function createPreview({
  areaCommands,
  deliveryCommands,
  navigationCommands,
  policyCommands,
  reviewCommands,
  shellCommands,
  workflowCommands,
  views: { mountPmReview, mountPreviewOverview, mountPrototypePanel },
}: Options) {
  // The prototype panel is a typed React view with stable ids; only its controller state lives here.
  const panelHost = ui['prototype-panel-host']!;
  const panel = mountPrototypePanel(panelHost, {
    selectScenario,
    run: () => runExample(panel.get().scenarioId),
    closeRun: () => boardAction('workspace:example-close', { id: navigationState.selected }),
    showPolicy: () => {
      const scenario = prototypeScenarios().find(item => item.id === panel.get().scenarioId);
      if (!scenario) return;
      policyCommands.openPolicyAction();
      policyCommands.setPolicy(scenario.policyId);
    },
    openRegistered: openRegisteredPrototype,
    startReview,
    openWorkflow: () => workflowCommands.openSelectedPrototype(),
    openHandoff: trigger => deliveryCommands.openHandoffReview(trigger),
  });
  const setOverview = mountPreviewOverview({
    design: ui['design-preview-host']!,
    prototype: ui['prototype-overview-host']!,
    policy: ui['policy-prototype-host']!,
  }, {
    selectDesign(revision) {
      previewState.designPreviewRevision = revision;
      renderPrototype();
      if (previewState.activeDesign) openDesignPreview(revision);
    },
    openDesign(revision) {
      freeUpCanvas();
      openDesignPreview(revision);
    },
    closeDesign: () => boardAction('workspace:design-close', { id: navigationState.selected }),
    editDesign(revision) {
      const editor = workspaceState.frameEditors.find(item =>
        item.frameId === navigationState.selected && item.designRevision === revision);
      if (!editor || areaCommands.resumeScreenEdit(editor)) return;
      areaCommands.startScreenEdit(undefined, editor, 'ai', { preselect: true });
    },
    openPrototype(focusRegistered) {
      navigationCommands.openTab('prototype');
      const registered = focusRegistered && panelHost.querySelector<HTMLButtonElement>('#open-review-prototype:enabled');
      (registered || ui['tab-prototype']!).focus({ preventScroll: true });
    },
  });
  const pmHost = ui['pm-review-host']!;
  const setPm = mountPmReview(pmHost, {
    launch: launchPm,
    close: () => boardAction('workspace:pm-close'),
    compare(version) {
      if (previewState.pmSession?.mode !== 'compare' || previewState.pmSession.step !== 'ready') return;
      boardAction('workspace:pm-compare', { version, spacing: version === 'after' ? workspaceState.pmReview?.comparison : null });
    },
  });
  // The native disclosure still hosts the shared policy reader and resets when switching screens.
  ui['pm-source'] = pmHost.querySelector<HTMLElement>('#pm-source')!;
  ui['pm-source-details'] = pmHost.querySelector<HTMLDetailsElement>('#pm-source-details')!;

  // A review link made for an older draft never reaches a newer draft's prototype.
  function reviewPrototypeFor(id = navigationState.selected) {
    const draft = work(id).draft;
    if (!id || !draft || !policyCommands.currentDraft(id) || reviewCommands.changedReviewLink(id)) return;
    const entry = workspaceState.reviewPrototypes.find(item => item?.frameId === id && item.digest === draft.digest);
    const url = entry && reviewPrototypeUrl(entry.url);
    if (entry && url && typeof entry.label === 'string') return { label: entry.label, digest: entry.digest, url };
  }

  function prototypeScenarios() {
    const id = navigationState.selected;
    const frame = id === undefined ? undefined : navigationState.frames.get(id);
    return (frame?.policies ?? []).flatMap(rule =>
      rule.scenarios.map(scenario => ({ ...scenario, policyId: rule.id, policyTitle: rule.title })));
  }

  // Replacing the scenario list resets the selection to the first scenario, as reselecting a screen always did.
  function resetScenarios() {
    const scenarios = prototypeScenarios();
    panel.set({ scenarios: scenarios.map(({ id, title }) => ({ id, title })), scenarioId: scenarios[0]?.id ?? '' });
  }

  function selectScenario(id: string) {
    panel.set({ scenarioId: id });
    renderPrototype();
  }

  function renderPm() {
    const review = workspaceState.pmReview;
    const visible = Boolean(review && navigationState.selected === review.frameId);
    ui['screen-overview']!.toggleAttribute('data-pm-overview', visible);
    navigationCommands.setScreenTabLabel(visible ? '검토' : '화면');
    if (!review || !visible) {
      setPm({ visible: false });
      return;
    }
    const editor = workspaceState.frameEditor;
    setPm({
      visible,
      buildVersion: review.commit.slice(0, 8),
      policyVersion: review.policyRevision.slice(0, 8),
      spacing: review.comparison && editor ? {
        before: editor.spacing[editor.baseline]!,
        after: editor.spacing[review.comparison]!,
      } : undefined,
      session: previewState.pmSession && { ...previewState.pmSession },
    });
  }

  function renderPrototype() {
    const scenarios = prototypeScenarios();
    const scenario = scenarios.find(item => item.id === panel.get().scenarioId);
    const selected = navigationState.selected;
    const record = work(selected);
    const approvedRun = policyCommands.approved(selected) && record.draft?.manifest.interaction === 'send-and-complete';
    const running = previewState.activeExample?.frameId === navigationState.selected && Boolean(scenario);
    const designChoices = workspaceState.frameEditors.filter(editor => {
      if (editor.frameId !== navigationState.selected) return false;
      const edit = areaCommands.screenEditWork(editor);
      return Boolean(edit?.preview ?? edit?.applied);
    });
    const designEditor = designChoices.find(editor => editor.designRevision === previewState.designPreviewRevision) ?? designChoices[0];
    const design = designEditor && areaCommands.screenEditWork(designEditor);
    const designValue = design?.preview ?? design?.applied;
    const hasDesign = Boolean(designValue);
    const designOpen = hasDesign && previewState.activeDesign === designEditor?.designRevision;
    const paused = selected === undefined ? undefined : editState.pausedScreenEdits.get(selected) as {
      draft: { patch?: unknown }; editing: { editor: FrameEditor };
    } | undefined;
    const showingPausedDraft = Boolean(paused?.draft.patch && paused.editing.editor.designRevision === designEditor?.designRevision);
    const registered = reviewPrototypeFor(navigationState.selected);
    const workflow = workflowCommands.workflowForScreen(navigationState.selected);
    const hasWorkflow = workflowCommands.renderWorkflowPrototypePanel(workflow);
    const handoffReviewable = navigationState.selected === workspaceState.handoffFrameId && policyCommands.approved(navigationState.selected);
    const available = Boolean(scenario || approvedRun || registered || hasWorkflow || handoffReviewable);
    const responseReview = approvedRun && record.review?.digest === record.draft?.digest;
    const approvedStatus = responseReview ? '같은 대화의 질문과 최종 답변을 확인했습니다.' :
      '프로토타입 미검수 · 승인 정책의 메시지와 응답을 확인합니다.';
    const reviewRecord = handoffReviewable ? work(navigationState.selected).handoffReview : undefined;
    panel.set({
      policyTitle: scenario?.policyTitle ?? '',
      running, runHidden: Boolean(running && previewState.activeExample?.scenario === scenario?.id),
      busy: activity.busy, available,
      workflow: hasWorkflow || undefined,
      registered: registered && {
        label: registered.label,
        status: policyCommands.approved(navigationState.selected) ? '승인된 정책과 일치' : '현재 초안과 일치',
        detail: '정책 버전 ' + registered.digest.slice(0, 8) + ' · ' + new URL(registered.url).origin,
      },
      approved: approvedRun ? { status: approvedStatus } : undefined,
      handoff: handoffReviewable ? {
        record: reviewRecord ? '수동 확인 기록 · ' + formatReviewTime(reviewRecord.at) + (reviewRecord.observed ? ' · ' + reviewRecord.observed : '') : '',
      } : undefined,
    });
    setOverview({
      choices: designChoices.map(editor => ({ label: editor.label, revision: editor.designRevision })),
      revision: designEditor?.designRevision ?? '',
      designStatus: areaCommands.editPreviewState(design),
      designDescription: !hasDesign || !designEditor ? '' : typeof designValue === 'string'
        ? designEditor.label + ' · ' + designPropertyLabel(designEditor.property) + ' · 기준 화면 ' +
          designBaselineValue(designEditor) + 'px · 편집 시안 ' + designEditor.spacing[designValue] + 'px'
        : designEditor.label + ' · 기준 화면과 편집 시안 비교',
      designOpen, hasDesign, showingPausedDraft, available, busy: activity.busy, registered: Boolean(registered),
      prototypeSummary: hasWorkflow ? workflowCommands.workflowPrototypeStatus(workflow) :
        scenarios.length ? '합성 동작 · ' + scenarios.length + '개 시나리오' :
        approvedRun ? approvedStatus :
        registered ? '개발자가 등록한 로컬 프로토타입' :
        handoffReviewable ? '전달용 프로토타입 수동 확인' : '',
    });
  }

  function freeUpCanvas() {
    if (document.body.hasAttribute('data-compact') &&
        !matchMedia('(min-width: 900px) and (orientation: landscape) and (pointer: coarse)').matches) navigationCommands.setProperties(false);
  }

  function runExample(scenario: string, id = navigationState.selected) {
    if (!scenario || activity.busy) return;
    freeUpCanvas();
    boardAction('workspace:example', { id, scenario });
    notice('선택한 화면에서 프로토타입을 엽니다.');
  }

  function launchPm(mode: PmMode) {
    if (!workspaceState.pmReview || navigationState.selected !== workspaceState.pmReview.frameId) return;
    if (mode !== 'compare') freeUpCanvas();
    boardAction('workspace:pm-open', { id: navigationState.selected, mode });
  }

  function recordReview() {
    const run = previewState.currentRun;
    if (activity.busy || !run || !previewState.reportedPass || previewState.reportedPass !== run.token) return;
    const { token, frameId } = run;
    previewState.reportedPass = undefined;
    void shellCommands.perform('검수 결과를 저장하고 있습니다.', async () => {
      workspaceState.state = await request<Workspace>('/api/review', { token, frameId });
      notice('프로토타입 응답 확인을 기록했습니다.');
    });
  }

  const boardMessages = {
    'board:example'(item: { frameId?: string; scenario: string }) {
      previewState.activeExample = item.frameId ? { frameId: item.frameId, scenario: item.scenario } : undefined;
      if (!previewState.activeExample && document.activeElement === panelHost.querySelector('#close-example')) {
        renderPrototype();
        panelHost.querySelector<HTMLButtonElement>('#run-example')?.focus({ preventScroll: true });
      } else renderPrototype();
    },
    'board:design'(item: { designRevision?: string }) {
      previewState.activeDesign = item.designRevision;
      renderPrototype();
    },
    'board:design-unavailable'() { notice('현재 화면에서 편집 시안을 열지 못했습니다.', true); },
    'board:pm-open'(item: { frameId: string; mode: PmMode }) {
      if (item.frameId !== navigationState.selected || item.frameId !== workspaceState.pmReview?.frameId) return;
      previewState.pmSession = { mode: item.mode, step: 'loading', version: 'before' };
      renderPm();
    },
    'board:pm-close'(item: { frameId: string; mode: PmMode }) {
      if (item.frameId !== navigationState.selected || item.mode !== previewState.pmSession?.mode) return;
      previewState.pmSession = undefined;
      renderPm();
    },
    'board:pm-step'(item: { frameId: string; mode: PmMode; step: PmStep }) {
      if (item.frameId !== navigationState.selected || !previewState.pmSession || item.mode !== previewState.pmSession.mode) return;
      previewState.pmSession.step = item.step;
      renderPm();
    },
    'board:pm-compared'(item: { frameId: string; version: PmVersion }) {
      if (item.frameId !== navigationState.selected || previewState.pmSession?.mode !== 'compare') return;
      previewState.pmSession.version = item.version;
      renderPm();
    },
    'board:closed-run'(item: { token: string }) {
      if (previewState.currentRun?.token === item.token) previewState.currentRun = undefined;
    },
    'board:pass'(item: { token: string }) {
      if (previewState.currentRun?.token === item.token) {
        previewState.reportedPass = item.token;
        recordReview();
      }
    },
  };

  function openDesignPreview(designRevision: string) {
    const id = navigationState.selected;
    const hasConversation = areaCommands.screenEditConversations(id).some(entry => entry.designRevision === designRevision);
    boardAction('workspace:design-open', { id, designRevision, conversation: hasConversation ? designRevision : undefined });
  }

  function openRegisteredPrototype() {
    const id = navigationState.selected;
    const registered = reviewPrototypeFor(id);
    if (!id || !registered) return;
    // Explicit user action only: a separate top-level context, no opener, no referrer.
    const link = document.createElement('a');
    const params = new URLSearchParams({ screen: id, draft: registered.digest });
    link.href = projectUrl('/open-review-prototype?' + params);
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.click();
  }

  function startReview() {
    const frameId = navigationState.selected;
    void shellCommands.perform('선택한 화면에서 검수를 준비하고 있습니다.', async () => {
      previewState.currentRun = await request<PrototypeRun>('/api/run', { frameId });
      navigationCommands.setProperties(false);
      boardAction('workspace:run', { run: previewState.currentRun, sample: work(frameId).draft?.manifest.sample });
      notice('프로토타입에 확인용 메시지를 보내고 응답이 끝날 때까지 기다려 주세요.');
    });
  }

  return {
    boardMessages,
    prototypeScenarios,
    recordReview,
    renderPm,
    resetScenarios,
    selectScenario,
    renderPrototype,
    runExample,
  };
}
