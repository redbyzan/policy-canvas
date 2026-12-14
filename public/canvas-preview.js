import { boardAction, formatReviewTime, notice, projectUrl, request, ui, work } from './canvas-context.js';
import { workflowPrototypeStatus } from './canvas-conversations.js';
import { activity, navigationState, previewState, workspaceState } from './canvas-state.js';
import { designBaselineValue, designPropertyLabel } from './composer-edit.mjs';
import { reviewPrototypeUrl } from './review-prototype.mjs';

export function createPreview({
  areaCommands,
  navigationCommands,
  policyCommands,
  reviewCommands,
  shellCommands,
  workflowCommands,
}) {
  // A review link made for an older draft never reaches a newer draft's prototype.
  function reviewPrototypeFor(id = navigationState.selected) {
    const draft = work(id).draft;
    if (!id || !draft || !policyCommands.currentDraft(id) || reviewCommands.changedReviewLink(id)) return;
    const entry = workspaceState.reviewPrototypes.find(item => item?.frameId === id && item.digest === draft.digest);
    const url = entry && reviewPrototypeUrl(entry.url);
    if (url && typeof entry.label === 'string') return { label: entry.label, digest: entry.digest, url };
  }

  function prototypeScenarios() {
    return (navigationState.frames.get(navigationState.selected)?.policies ?? []).flatMap(rule =>
      rule.scenarios.map(scenario => ({ ...scenario, policyId: rule.id, policyTitle: rule.title })));
  }

  function renderPm() {
    const visible = Boolean(workspaceState.pmReview && navigationState.selected === workspaceState.pmReview.frameId);
    ui['pm-review'].hidden = !visible;
    ui['screen-overview'].toggleAttribute('data-pm-overview', visible);
    ui['tab-screen'].textContent = visible ? '검토' : '화면';
    if (!visible) return;
    const mode = previewState.pmSession?.mode;
    const step = previewState.pmSession?.step;
    const running = Boolean(mode && mode !== 'compare');
    const comparison = mode === 'compare';
    const after = comparison && previewState.pmSession.version === 'after';
    ui['pm-build-label'].textContent = after ? '비교용 시안 · 아래 여백 ' + workspaceState.frameEditor.spacing[workspaceState.pmReview.comparison] + 'px' : '현재 기준 화면';
    ui['pm-build-version'].textContent = workspaceState.pmReview.commit.slice(0, 8);
    ui['pm-run'].textContent = running ? '다시 실행' : '시나리오 실행';
    ui['pm-close-run'].hidden = !running;
    ui['pm-run-progress'].hidden = !running;
    ui['pm-run-status'].textContent = {
      loading: '검토 화면을 불러오는 중입니다.',
      ready: mode === 'no-reply' ? '답변이 없는 상황입니다. 메시지를 보내 보세요.' : '캔버스에서 메시지를 입력하고 보내기를 누르세요.',
      sent: '말풍선이 표시됐습니다. 답변을 기다립니다.',
      answered: '이 합성 대화에서 표시 순서를 확인했습니다.',
      missing: '이 실행에서 같은 대화의 답변을 확인하지 못했습니다.',
      unavailable: '현재 화면 버전에서 시나리오를 열지 못했습니다.',
    }[step] ?? '';
    const messageShown = ['sent', 'answered', 'missing'].includes(step);
    ui['pm-message-step'].textContent = messageShown ? '표시 확인' : '대기';
    ui['pm-message-step'].dataset.state = messageShown ? 'passed' : '';
    ui['pm-answer-step'].textContent = step === 'answered' ? '표시 확인' : step === 'missing' ? '미확인' : '대기';
    ui['pm-answer-step'].dataset.state = step === 'answered' ? 'passed' : step === 'missing' ? 'missing' : '';
    ui['pm-compare'].hidden = comparison && step !== 'unavailable';
    ui['pm-compare-controls'].hidden = !comparison;
    for (const version of ['before', 'after']) {
      ui['pm-' + version].disabled = step !== 'ready';
      ui['pm-' + version].setAttribute('aria-pressed', String(version === (after ? 'after' : 'before')));
    }
  }

  function renderPrototype() {
    const scenarios = prototypeScenarios();
    const scenario = scenarios.find(item => item.id === ui.scenario.value);
    const approvedRun = policyCommands.approved(navigationState.selected) && work(navigationState.selected).draft.manifest.interaction === 'send-and-complete';
    const running = previewState.activeExample?.frameId === navigationState.selected && Boolean(scenario);
    const designChoices = workspaceState.frameEditors.filter(editor => {
      if (editor.frameId !== navigationState.selected) return false;
      const edit = areaCommands.screenEditWork(editor);
      return Boolean(edit?.preview ?? edit?.applied);
    });
    const designEditor = designChoices.find(editor => editor.designRevision === previewState.designPreviewRevision) ?? designChoices[0];
    const design = designEditor && areaCommands.screenEditWork(designEditor);
    const designSpacing = design?.preview ?? design?.applied;
    const hasDesign = Boolean(designSpacing);
    const designOpen = hasDesign && previewState.activeDesign === designEditor.designRevision;
    const registered = reviewPrototypeFor(navigationState.selected);
    const workflow = workflowCommands.workflowForScreen(navigationState.selected);
    const hasWorkflow = workflowCommands.renderWorkflowPrototypePanel(workflow);
    const handoffReviewable = navigationState.selected === workspaceState.handoffFrameId && policyCommands.approved(navigationState.selected);
    const available = Boolean(scenario || approvedRun || registered || hasWorkflow || handoffReviewable);
    ui['prototype-options'].hidden = !scenario;
    ui['prototype-empty'].hidden = available;
    ui['review-prototype'].hidden = !registered;
    ui['policy-prototype'].hidden = !registered;
    ui['review-prototype-label'].textContent = registered?.label ?? '';
    ui['review-prototype-status'].textContent = policyCommands.approved(navigationState.selected) ? '승인된 정책과 일치' : '현재 초안과 일치';
    ui['review-prototype-detail'].textContent = registered ? '정책 버전 ' + registered.digest.slice(0, 8) + ' · ' + new URL(registered.url).origin : '';
    ui['open-review-prototype'].disabled = !registered;
    ui['approved-prototype'].hidden = !approvedRun;
    const responseReview = approvedRun && work(navigationState.selected).review?.digest === work(navigationState.selected).draft.digest;
    ui['approved-prototype-status'].textContent = responseReview ? '같은 대화의 질문과 최종 답변을 확인했습니다.' :
      '프로토타입 미검수 · 승인 정책의 메시지와 응답을 확인합니다.';
    const areaPicker = ui['design-preview-area'];
    areaPicker.hidden = designChoices.length < 2;
    areaPicker.replaceChildren(...designChoices.map(editor => new Option(editor.label, editor.designRevision)));
    areaPicker.value = designEditor?.designRevision ?? '';
    ui['design-preview-status'].textContent = areaCommands.editPreviewState(design);
    ui['design-preview-status'].toggleAttribute('data-available', hasDesign);
    ui['design-preview-description'].textContent = hasDesign
      ? designEditor.label + ' · ' + designPropertyLabel(designEditor.property) + ' · 기준 화면 ' +
        designBaselineValue(designEditor) + 'px · 편집 시안 ' + designEditor.spacing[designSpacing] + 'px'
      : '';
    ui['design-preview-description'].hidden = !hasDesign;
    ui['design-preview-actions'].hidden = !hasDesign;
    ui['view-design'].hidden = designOpen;
    ui['close-design'].hidden = !designOpen;
    ui['view-design'].disabled = activity.busy;
    ui['edit-design-preview'].disabled = activity.busy;
    ui.scenario.hidden = ui['scenario-label'].hidden = scenarios.length < 2;
    ui['scenario-name'].hidden = scenarios.length !== 1;
    ui['scenario-name'].textContent = scenario?.title ?? '';
    ui['prototype-policy-name'].textContent = scenario?.policyTitle ?? '';
    ui['prototype-running'].hidden = !running;
    ui['close-example'].hidden = !running;
    ui['run-example'].hidden = running && previewState.activeExample.scenario === scenario.id;
    ui['run-example'].disabled = activity.busy || !scenario;
    ui.review.disabled = activity.busy;
    ui['handoff-review'].hidden = !handoffReviewable;
    ui['handoff-review-open'].disabled = activity.busy;
    const reviewRecord = handoffReviewable ? work(navigationState.selected).handoffReview : undefined;
    ui['handoff-review-record'].hidden = !reviewRecord;
    ui['handoff-review-record'].textContent = reviewRecord
      ? '수동 확인 기록 · ' + formatReviewTime(reviewRecord.at) +
        (reviewRecord.observed ? ' · ' + reviewRecord.observed : '')
      : '';
    ui['overview-prototype-status'].textContent = available ? '확인 가능' : '미등록';
    ui['overview-prototype-status'].toggleAttribute('data-available', available);
    ui['overview-prototype-summary'].textContent = hasWorkflow ? workflowPrototypeStatus(workflow) :
      scenarios.length ? '합성 동작 · ' + scenarios.length + '개 시나리오' :
      approvedRun ? ui['approved-prototype-status'].textContent :
      registered ? '개발자가 등록한 로컬 프로토타입' :
      handoffReviewable ? '전달용 프로토타입 수동 확인' : '';
    ui['overview-prototype-summary'].hidden = !available;
    ui['open-prototype'].hidden = !available;
  }

  function freeUpCanvas() {
    if (document.body.hasAttribute('data-compact') &&
        !matchMedia('(min-width: 900px) and (orientation: landscape) and (pointer: coarse)').matches) navigationCommands.setProperties(false);
  }

  function runExample(scenario, id = navigationState.selected) {
    if (!scenario || activity.busy) return;
    freeUpCanvas();
    boardAction('workspace:example', { id, scenario });
    notice('선택한 화면에서 프로토타입을 엽니다.');
  }

  function launchPm(mode) {
    if (!workspaceState.pmReview || navigationState.selected !== workspaceState.pmReview.frameId) return;
    if (mode !== 'compare') freeUpCanvas();
    boardAction('workspace:pm-open', { id: navigationState.selected, mode });
  }

  function recordReview() {
    if (activity.busy || !previewState.reportedPass || previewState.reportedPass !== previewState.currentRun?.token) return;
    const { token, frameId } = previewState.currentRun;
    previewState.reportedPass = undefined;
    void shellCommands.perform('검수 결과를 저장하고 있습니다.', async () => {
      workspaceState.state = await request('/api/review', { token, frameId });
      notice('프로토타입 응답 확인을 기록했습니다.');
    });
  }

  const boardMessages = {
    'board:example'(item) {
      previewState.activeExample = item.frameId ? { frameId: item.frameId, scenario: item.scenario } : undefined;
      if (!previewState.activeExample && document.activeElement === ui['close-example']) {
        renderPrototype();
        ui['run-example'].focus({ preventScroll: true });
      } else renderPrototype();
    },
    'board:design'(item) {
      previewState.activeDesign = item.designRevision;
      renderPrototype();
    },
    'board:design-unavailable'() { notice('현재 화면에서 편집 시안을 열지 못했습니다.', true); },
    'board:pm-open'(item) {
      if (item.frameId !== navigationState.selected || item.frameId !== workspaceState.pmReview?.frameId) return;
      previewState.pmSession = { mode: item.mode, step: 'loading', version: 'before' };
      renderPm();
    },
    'board:pm-close'(item) {
      if (item.frameId !== navigationState.selected || item.mode !== previewState.pmSession?.mode) return;
      previewState.pmSession = undefined;
      renderPm();
    },
    'board:pm-step'(item) {
      if (item.frameId !== navigationState.selected || item.mode !== previewState.pmSession?.mode) return;
      previewState.pmSession.step = item.step;
      renderPm();
    },
    'board:pm-compared'(item) {
      if (item.frameId !== navigationState.selected || previewState.pmSession?.mode !== 'compare') return;
      previewState.pmSession.version = item.version;
      renderPm();
    },
    'board:closed-run'(item) {
      if (previewState.currentRun?.token === item.token) previewState.currentRun = undefined;
    },
    'board:pass'(item) {
      if (previewState.currentRun?.token === item.token) {
        previewState.reportedPass = item.token;
        recordReview();
      }
    },
  };

  function mount() {
    ui['open-prototype'].addEventListener('click', () => {
      navigationCommands.openTab('prototype');
      ui['tab-prototype'].focus({ preventScroll: true });
    });

    ui['policy-open-prototype'].addEventListener('click', () => {
      navigationCommands.openTab('prototype');
      (ui['open-review-prototype'].disabled ? ui['tab-prototype'] : ui['open-review-prototype']).focus({ preventScroll: true });
    });

    ui['open-review-prototype'].addEventListener('click', () => {
      const registered = reviewPrototypeFor(navigationState.selected);
      if (!registered) return;
      // Explicit user action only: a separate top-level context, no opener, no referrer.
      const link = document.createElement('a');
      const params = new URLSearchParams({ screen: navigationState.selected, draft: registered.digest });
      link.href = projectUrl('/open-review-prototype?' + params);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.click();
    });

    ui.scenario.addEventListener('change', renderPrototype);

    ui['show-prototype-policy'].addEventListener('click', () => {
      const scenario = prototypeScenarios().find(item => item.id === ui.scenario.value);
      if (!scenario) return;
      policyCommands.openPolicyAction();
      policyCommands.setPolicy(scenario.policyId);
    });

    ui['run-example'].addEventListener('click', () => runExample(ui.scenario.value));

    ui['close-example'].addEventListener('click', () => boardAction('workspace:example-close', { id: navigationState.selected }));

    ui['view-design'].addEventListener('click', () => {
      freeUpCanvas();
      boardAction('workspace:design-open', { id: navigationState.selected, designRevision: ui['design-preview-area'].value });
    });

    ui['design-preview-area'].addEventListener('change', () => {
      previewState.designPreviewRevision = ui['design-preview-area'].value;
      renderPrototype();
      if (previewState.activeDesign) boardAction('workspace:design-open', { id: navigationState.selected, designRevision: previewState.designPreviewRevision });
    });

    ui['close-design'].addEventListener('click', () => boardAction('workspace:design-close', { id: navigationState.selected }));

    ui['edit-design-preview'].addEventListener('click', () => {
      const editor = workspaceState.frameEditors.find(item => item.frameId === navigationState.selected && item.designRevision === ui['design-preview-area'].value);
      if (editor) areaCommands.startScreenEdit(undefined, editor, { preselect: true });
    });

    ui['pm-run'].addEventListener('click', () => launchPm(previewState.pmSession?.mode === 'no-reply' ? 'no-reply' : 'send'));

    ui['pm-no-reply'].addEventListener('click', () => launchPm('no-reply'));

    ui['pm-compare'].addEventListener('click', () => launchPm('compare'));

    for (const id of ['pm-close-run', 'pm-close-compare']) {
      ui[id].addEventListener('click', () => boardAction('workspace:pm-close'));
    }

    for (const version of ['before', 'after']) {
      ui['pm-' + version].addEventListener('click', () => {
        if (previewState.pmSession?.mode !== 'compare' || previewState.pmSession.step !== 'ready') return;
        boardAction('workspace:pm-compare', { version, spacing: version === 'after' ? workspaceState.pmReview.comparison : null });
      });
    }

    ui.review.addEventListener('click', () => {
      const frameId = navigationState.selected;
      void shellCommands.perform('선택한 화면에서 검수를 준비하고 있습니다.', async () => {
        previewState.currentRun = await request('/api/run', { frameId });
        navigationCommands.setProperties(false);
        boardAction('workspace:run', { run: previewState.currentRun, sample: work(frameId).draft.manifest.sample });
        notice('프로토타입에 확인용 메시지를 보내고 응답이 끝날 때까지 기다려 주세요.');
      });
    });
  }

  function loadPmReview(review) {
    workspaceState.pmReview = review;
    if (review) {
      reviewCommands.setInlinePolicy('pm-source', review.source);
      ui['pm-policy-version'].textContent = review.policyRevision.slice(0, 8);
      ui['pm-spacing-label'].textContent = review.comparison ? workspaceState.frameEditor.spacing[workspaceState.frameEditor.baseline] + 'px → ' +
        workspaceState.frameEditor.spacing[review.comparison] + 'px' : '';
      ui['pm-compare-title'].parentElement.hidden = !review.comparison;
    }
  }

  return {
    boardMessages,
    mount,
    prototypeScenarios,
    recordReview,
    renderPm,
    renderPrototype,
    runExample,
    loadPmReview,
  };
}
