import { mountWorkflowPolicyEditor } from './canvas-react/canvas.js';
import { renderPolicyStory } from './policy-document.js';
import { prototypeObservationStatus, workflowPrototypeStatus, workflowVerification } from './canvas-conversations.js';
import { conversationActive, formatReviewTime, notice, projectUrl, request, ui, work } from './canvas-context.js';
import { activity, editState, navigationState, policyState, workspaceState } from './canvas-state.js';
import { parseStateEvent, verificationCases, workflowStates } from './workflow-machine.mjs';

export function createWorkflow({ composerCommands, conversationsCommands, policyCommands, reviewCommands, shellCommands }) {
  const workflowPanels = new Map();
  let workflowPolicyEditor;
  const policyEditor = mountWorkflowPolicyEditor({
    slot: ui['workflow-policy-editor-slot'],
    onSubmit: source => submitWorkflowPolicy(source),
    onCancel: () => cancelWorkflowPolicy(),
  });
  let prototypeDialog;

  function conversationWorkflow(entry) {
    return Boolean(entry && (conversationsCommands.isProjectPolicyConversation(entry) || entry.workflowPolicy || workflowPanels.has(entry.id)));
  }

  function workflowConversationLink(entry) {
    return conversationsCommands.conversationLocation(entry, conversationsCommands.isProjectPolicyConversation(entry) ? '/conversations' : '/');
  }

  function workflowForScreen(id) {
    if (!id) return;
    return Object.values(workspaceState.state.conversations ?? {}).find(entry => entry.workflowPolicy && entry.screenReceipt?.id === id);
  }

  function workflowDraftLink(id) {
    const params = new URLSearchParams({ screen: id, panel: 'policy' });
    const draft = work(id).draft;
    if (draft?.digest) params.set('draft', draft.digest);
    return projectUrl('/?' + params);
  }

  function renderWorkflowReviewHistory(entry) {
    const current = workflowVerification(entry);
    const previous = [...(entry.prototypeVerifications ?? [])].reverse().filter(report => report.at !== current?.at);
    ui['workflow-review-history'].hidden = previous.length === 0;
    ui['workflow-review-history-list'].replaceChildren(...previous.map(report => {
      const row = document.createElement('li');
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      const passed = report.cases.filter(item => item.passed).length;
      summary.textContent = [prototypeObservationStatus(report), passed + '/' + report.cases.length + '개 사례',
        report.at && formatReviewTime(report.at)].filter(Boolean).join(' · ');
      const version = document.createElement('p');
      version.className = 'screen-notes';
      version.textContent = '정책 ' + report.version.draftDigest.slice(0, 8) + ' · 실행 ' + report.version.artifact.slice(0, 8);
      const list = document.createElement('ul');
      for (const item of report.cases) {
        const observation = document.createElement('li');
        observation.textContent = item.label + ' · ' + workflowCaseText(item.observed);
        list.append(observation);
      }
      details.append(summary, version, list);
      row.append(details);
      return row;
    }));
  }

  function usesStoryDiscussion(entry) {
    return conversationsCommands.isProjectPolicyConversation(entry) && !entry.canvasFileId &&
      !entry.workflowPolicy && !entry.screenReceipt;
  }

  function renderConversationWorkflow(entry, allowed) {
    const visible = allowed && conversationWorkflow(entry);
    const editing = visible && workflowPolicyEditor === entry.id;
    const expanded = visible && (editing || (workflowPanels.get(entry.id) ??
      (usesStoryDiscussion(entry) || !(ui.message.value.trim() || entry.history.some(message => message.role === 'user')))));
    const panel = ui['conversation-workflow'];
    const details = ui['workflow-details'];
    const position = panel.hidden === visible || (visible && details.hidden === expanded) ? conversationsCommands.captureChatScroll() : undefined;
    ui['workflow-toggle'].hidden = !allowed || visible;
    ui['workflow-toggle'].setAttribute('aria-expanded', String(visible));
    panel.hidden = !visible;
    panel.toggleAttribute('data-compact', visible && !expanded);
    details.hidden = !expanded;
    const collapse = ui['workflow-collapse'];
    collapse.setAttribute('aria-expanded', String(expanded));
    collapse.textContent = expanded ? '접기' : '펼치기';
    collapse.disabled = editing;
    if (position) conversationsCommands.restoreChatScroll(position);
    if (!visible) return;
    renderWorkflowReviewHistory(entry);

    const { workflowPolicy: policy, screenReceipt, prototypeReceipt } = entry;
    const file = workspaceState.state.canvasFiles?.[entry.canvasFileId];
    const fileScreen = Boolean(file && entry.canvasFilePurpose === 'screen');
    const canPrepareScreen = workspaceState.screenAuthoring || Boolean(file);
    const storyFirst = conversationsCommands.isProjectPolicyConversation(entry) && !entry.canvasFileId;
    panel.toggleAttribute('data-story-first', storyFirst);
    const proposal = entry.proposedStory?.historyLength === entry.history.length ? entry.proposedStory : undefined;
    const visibleStory = policy?.story ? policy : proposal;
    const composing = Boolean(ui.message.value.trim());
    const screenProposal = entry.screenProposal?.policyDigest === policy?.digest ? entry.screenProposal : undefined;
    const prototypeProposal = entry.prototypeProposalCurrent !== false ? entry.prototypeProposal : undefined;
    const screenId = screenReceipt?.id;
    const policyApproved = Boolean(screenId && policyCommands.approved(screenId));
    const report = workflowVerification(entry);
    const prototypeReady = prototypeReceipt && entry.prototypeCurrent !== false;
    const needsPolicy = (!policy && (!fileScreen || screenId)) || (screenId && !policyApproved);
    const active = storyFirst && !policy ? 'story' : needsPolicy ? 'policy' : !screenId ? 'screen' : 'prototype';
    ui['workflow-title'].textContent = screenReceipt?.title ?? screenProposal?.spec.title ?? policy?.title ??
      (storyFirst ? '사용자 스토리로 정책 시작' : '정책·화면 제작');
    ui['workflow-context'].textContent = file ? '참고 파일 · ' + file.name :
      conversationsCommands.isProjectPolicyConversation(entry) ? (screenReceipt ? '등록한 화면 · ' + screenReceipt.title : '프로젝트 정책 · 화면 연결 전') :
      '작업 기준 화면 · ' + (navigationState.frames.get(entry.frameId)?.title ?? entry.frameTitle);
    ui['workflow-story'].hidden = !visibleStory;
    ui['workflow-story-title'].textContent = policy?.story ? '사용자 스토리' : '제안된 사용자 스토리';
    renderPolicyStory(ui['workflow-story-facts'], visibleStory?.story);
    ui['workflow-story-journey'].replaceChildren(...(visibleStory?.journey ?? []).map(step => {
      const item = document.createElement('li');
      item.textContent = step;
      return item;
    }));
    ui['workflow-story-step'].hidden = !storyFirst;
    ui['workflow-story-status'].textContent = policy?.story ? '확인됨' : proposal ? '확인할 제안' : '협의 중';
    ui['workflow-policy-status'].textContent = policyApproved ? '승인됨' : screenId && policy ? '승인 대기' :
      policy ? '초안 작성됨' : '작성 전';
    ui['workflow-screen-status'].textContent = screenId ? '등록됨' : screenProposal ? '시안 준비됨' : '제작 전';
    ui['workflow-prototype-status'].textContent = workflowPrototypeStatus(entry);
    for (const stage of ['story', 'policy', 'screen', 'prototype']) {
      if (stage === active) ui['workflow-' + stage + '-step'].setAttribute('aria-current', 'step');
      else ui['workflow-' + stage + '-step'].removeAttribute('aria-current');
    }
    ui['workflow-policy-actions'].hidden = !policy || editing;
    ui['edit-workflow-policy'].disabled = activity.busy;
    policyEditor.setOpen(editing);
    policyEditor.setBusy(activity.busy);
    ui['workflow-preview-early'].hidden = !screenId || !policy || policyApproved || Boolean(prototypeProposal);
    ui['workflow-preview-early'].disabled = activity.busy || !ui.model.value;
    const screenLink = ui['workflow-screen-link'];
    screenLink.hidden = !screenId;
    if (screenId) screenLink.href = projectUrl('/?' + new URLSearchParams({ screen: screenId }));

    let next;
    if (!policy && storyFirst) next = proposal && !composing
      ? ['draft-policy', '이 스토리로 정책 초안 만들기', '제안된 스토리를 확인하세요. 바꿀 내용은 아래 대화에 적어 주세요.']
      : ['draft-story', 'AI와 스토리 정리', '누가 어떤 일을 하려는지, 여러 단계를 거쳐 무엇을 얻어야 하는지 대화에 적어 주세요.'];
    else if (!policy && (!fileScreen || screenId)) next = ['draft-policy', 'AI로 정책 초안 만들기', file ?
      '참고 파일을 바탕으로 적용 조건, 사용자 행동과 기대 결과를 정리합니다.' :
      '정책의 목적, 적용 조건, 사용자 행동과 기대 결과를 AI와 정리하세요.'];
    else if (!screenId && screenProposal) next = ['review-screen', '화면 시안 검토', policy ? '화면과 함께 등록할 정책을 확인하세요.' : '파일을 바탕으로 만든 화면 시안을 검토하세요.'];
    else if (!screenId) next = ['prepare-screen', 'AI로 화면 시안 만들기', canPrepareScreen ?
      (file ? '참고 파일을 바탕으로 화면 시안을 만듭니다.' : policy?.story
        ? '사용 흐름에서 이 화면이 맡을 단계와 보여줄 결과를 설명해 주세요.'
        : '원하는 화면을 설명하면 프로젝트 디자인 시스템으로 시안을 만듭니다.') :
      '화면을 만들려면 프로젝트 설정에서 디자인 시스템을 연결해 주세요.'];
    else if (!policyApproved) next = ['review-policy', '정책 열어 검토', prototypeProposal ?
      '합성 동작을 먼저 볼 수 있습니다. 관찰 결과를 기록하려면 이 화면의 정책을 승인하세요.' : '등록한 화면에 연결된 정책 내용을 열어 승인하세요.'];
    else if (prototypeProposal) next = ['preview-prototype', '실행 프로토타입 미리보기', '합성 동작을 확인한 뒤 프로토타입을 등록하세요.'];
    else if (prototypeReady) next = ['run-prototype', '프로토타입 실행', report?.passed ?
      '현재 실행 버전의 관찰 결과를 확인합니다.' : '동작을 확인하고 사례별 관찰 결과를 기록하세요.'];
    else next = ['prepare-prototype', 'AI로 프로토타입 만들기', '승인한 정책의 합성 동작을 확인할 수 있습니다.'];

    const [action, label, guidance] = next;
    const button = ui['workflow-next'];
    button.dataset.action = action;
    button.textContent = label;
    button.hidden = editing || (action === 'draft-story' && composing);
    button.disabled = activity.busy || (['draft-story', 'draft-policy', 'prepare-screen', 'prepare-prototype'].includes(action) && !ui.model.value) ||
      (action === 'prepare-screen' && !canPrepareScreen) ||
      ((action === 'draft-story' || action === 'draft-policy') && !file && !composing && !entry.history.some(message => message.role === 'user'));
    ui['workflow-guidance'].textContent = guidance;
    ui['workflow-guidance'].hidden = editing;
    const extra = ui['workflow-preview-early'];
    if (prototypeProposal && !policyApproved) {
      extra.hidden = false;
      extra.textContent = '합성 동작 보기';
      extra.disabled = activity.busy;
    } else if (policyApproved && prototypeReady && !prototypeProposal) {
      extra.hidden = false;
      extra.textContent = '프로토타입 다시 만들기';
    } else extra.textContent = 'AI로 실행 프로토타입 만들기';
  }

  async function changeWorkflow(entry, action, fields = {}) {
    ({ state: workspaceState.state } = await request('/api/conversation-workflow', {
      frameId: entry.frameId, conversationId: entry.id, action, ...fields,
    }));
  }

  function prepareWorkflow(entry, action) {
    const text = ui.message.value.trim();
    const noticeText = {
      'draft-story': '캔버스 AI가 사용자 스토리를 정리하고 있습니다.',
      'draft-policy': '확인한 내용으로 정책 초안을 작성하고 있습니다.',
      'prepare-screen': '프로젝트 디자인 시스템으로 화면 시안을 만들고 있습니다.',
      'prepare-prototype': '동작을 확인할 프로토타입을 만들고 있습니다.',
    };
    void shellCommands.perform(noticeText[action], async () => {
      await changeWorkflow(entry, action, { model: ui.model.value, effort: ui['model-effort'].value || undefined, text,
        ...(action === 'draft-policy' && entry.proposedStory && { storyDigest: entry.proposedStory.digest }) });
      if (text && conversationsCommands.currentConversation()?.id === entry.id && ui.message.value.trim() === text) {
        ui.message.value = '';
        ui.message.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (action === 'draft-story') workflowPanels.set(entry.id, true);
      notice('');
      if (conversationsCommands.currentConversation()?.id !== entry.id || !conversationActive() || editState.screenEditing || policyState.reviewFrame) return;
      conversationsCommands.renderHistory();
      composerCommands.renderComposer();
      if (action === 'prepare-prototype') {
        const saved = workspaceState.state.conversations?.[entry.id];
        if (saved?.prototypeProposal) openWorkflowPrototype(saved, true);
      } else {
        const heading = action === 'prepare-screen' ? ui['authored-screen-title'] : ui['workflow-title'];
        heading.scrollIntoView({ block: 'nearest' });
        heading.focus({ preventScroll: true });
      }
    });
  }

  function renderWorkflowPrototypePanel(entry) {
    const receipt = entry?.prototypeReceipt;
    ui['workflow-prototype-panel'].hidden = !receipt;
    if (!receipt) return false;
    ui['workflow-prototype-name'].textContent = receipt.title;
    const report = workflowVerification(entry);
    const stateLabel = workflowPrototypeStatus(entry);
    ui['workflow-prototype-summary'].textContent = [stateLabel,
      entry.prototypeCurrent === false ? '제작 대화에서 새 버전을 만드세요.' : '',
      report && '실행 ' + report.version.artifact.slice(0, 8) + ' · 정책 ' + report.version.draftDigest.slice(0, 8),
      report?.at && formatReviewTime(report.at)].filter(Boolean).join(' · ');
    ui['run-workflow-prototype'].disabled = activity.busy || entry.prototypeCurrent === false;
    ui['workflow-prototype-chat'].href = workflowConversationLink(entry);
    return true;
  }

  const workflowCases = verificationCases;
  const inputLabels = { empty: '빈 값', whitespace: '공백', valid: '유효한 이름' };
  const stateLabel = id => workflowStates.find(item => item.id === id)?.label ?? id;

  // Graph layout: straight success path on top, separate error and retry path below.
  const nodeBox = { input: [8, 12], complete: [212, 12], error: [110, 78] };
  const edgeDefs = [
    { id: 'valid', from: 'input', to: 'complete', cases: ['valid'], kind: 'ok', d: 'M80 29 H212', label: '유효한 값 제출' },
    { id: 'invalid', from: 'input', to: 'error', cases: ['empty', 'whitespace'], kind: 'error', d: 'M44 46 V95 H110', label: '빈 값·공백' },
    { id: 'retry', from: 'error', to: 'complete', cases: ['retry'], kind: 'ok', d: 'M182 95 H248 V46', label: '수정 후 제출' },
  ];

  const svgNode = (name, attrs = {}, text) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (text) node.textContent = text;
    return node;
  };

  const machineParts = { edges: new Map(), nodes: new Map(), rows: new Map() };
  let machineBuilt = false;

  function selectWorkflowCase(id, from) {
    const session = prototypeDialog;
    if (!session) return;
    session.selected = id;
    renderWorkflowMachine();
    (from ?? machineParts.rows.get(id)?.button)?.focus?.({ preventScroll: true });
  }

  function workflowPrototypeDetails(session, entry = workspaceState.state.conversations?.[session.conversationId]) {
    const details = session.preview ? entry?.prototypeProposalDetails : entry?.prototypeDetails;
    return details?.id === session.prototypeId ? details : undefined;
  }

  function workflowCaseForTransition(change, previous) {
    return workflowCases.find(item => {
      const [from, to, final] = item.path;
      const [first, second] = item.inputs;
      if (!final) return change.from === from && change.to === to && change.inputClass === first;
      return previous?.from === from && previous.to === to && previous.inputClass === first &&
        change.from === to && change.to === final && change.inputClass === second;
    });
  }

  // Built once: later renders only update attributes and text, so focus and selection survive.
  function buildWorkflowMachine() {
    if (machineBuilt) return;
    machineBuilt = true;
    const graph = ui['workflow-graph'];
    const svg = graph.querySelector('svg');
    for (const edge of edgeDefs) {
      const group = svgNode('g', { class: 'edge', 'data-kind': edge.kind });
      group.append(svgNode('path', { d: edge.d, class: 'hit' }), svgNode('path', { d: edge.d, class: 'route', 'marker-end': 'url(#wf-arrow)' }));
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.edge = edge.id;
      button.textContent = edge.label;
      button.setAttribute('aria-label', edge.label + ' · ' + stateLabel(edge.from) + '에서 ' + stateLabel(edge.to));
      const choose = () => {
        const index = edge.cases.indexOf(prototypeDialog?.selected);
        selectWorkflowCase(edge.cases[index < 0 ? 0 : index], button);
      };
      group.addEventListener('click', choose);
      button.addEventListener('click', choose);
      svg.append(group);
      graph.append(button);
      machineParts.edges.set(edge.id, { group, button });
    }
    const defs = svgNode('defs');
    const marker = svgNode('marker', { id: 'wf-arrow', viewBox: '0 0 8 8', refX: '7', refY: '4', markerWidth: '7', markerHeight: '7', markerUnits: 'userSpaceOnUse', orient: 'auto' });
    marker.append(svgNode('path', { d: 'M0 0 L8 4 L0 8 z', fill: 'context-stroke' }));
    defs.append(marker);
    svg.prepend(defs);
    for (const { id, label } of workflowStates) {
      const [x, y] = nodeBox[id];
      const group = svgNode('g', { class: 'node' });
      group.append(svgNode('rect', { x, y, width: 72, height: 34, rx: 8 }), svgNode('text', { x: x + 36, y: y + 21, 'text-anchor': 'middle' }, label));
      svg.append(group);
      machineParts.nodes.set(id, group);
    }
    const body = ui['workflow-case-results'].tBodies[0];
    for (const item of workflowCases) {
      const row = document.createElement('tr');
      row.dataset.case = item.id;
      const name = document.createElement('th');
      name.scope = 'row';
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = item.label;
      button.addEventListener('click', () => selectWorkflowCase(item.id, button));
      const binding = document.createElement('small');
      name.append(button, binding);
      const cells = [document.createElement('td'), document.createElement('td'), document.createElement('td')];
      cells[0].textContent = item.inputs.map(value => inputLabels[value]).join(' → ');
      const path = document.createElement('small');
      path.textContent = item.path.map(stateLabel).join(' → ');
      cells[0].append(path);
      cells[1].textContent = workflowCaseText({ error: item.expected.error, complete: item.expected.complete });
      row.append(name, ...cells);
      body.append(row);
      machineParts.rows.set(item.id, { row, button, binding, observed: cells[2] });
    }
  }

  function renderWorkflowMachine() {
    const session = prototypeDialog;
    if (!session) return;
    buildWorkflowMachine();
    const entry = workspaceState.state.conversations?.[session.conversationId];
    const preview = session.preview;
    const details = workflowPrototypeDetails(session, entry);
    const official = preview ? undefined : workflowVerification(entry);
    const live = details?.live === true;
    const selected = workflowCases.find(item => item.id === session.selected) ?? workflowCases[0];
    const actual = session.actual ?? 'input';
    const last = session.last;
    const lastEdge = last && edgeDefs.find(edge => edge.from === last.from && edge.to === last.to && (edge.kind === 'ok') === (last.inputClass === 'valid'));
    for (const [id, group] of machineParts.nodes) group.toggleAttribute('data-actual', live && id === actual);
    for (const edge of edgeDefs) {
      const { group, button } = machineParts.edges.get(edge.id);
      const onPath = edge.cases.includes(selected.id) && selected.path.some((id, index) => id === edge.to && selected.path[index - 1] === edge.from);
      group.dataset.selected = String(onPath);
      group.toggleAttribute('data-actual', Boolean(live && lastEdge === edge));
      button.setAttribute('aria-pressed', String(onPath));
    }
    for (const item of workflowCases) {
      const parts = machineParts.rows.get(item.id);
      const result = official?.cases.find(entryCase => entryCase.id === item.id);
      parts.row.dataset.selected = String(item.id === selected.id);
      parts.button.setAttribute('aria-pressed', String(item.id === selected.id));
      const text = result ? (result.passed ? '통과 · ' : '미통과 · ') + workflowCaseText(result.observed) : preview ? '등록 후 검수' : '저장된 검수 없음';
      if (parts.observed.textContent !== text) parts.observed.textContent = text;
      if (result) parts.observed.dataset.passed = String(result.passed); else delete parts.observed.dataset.passed;
      const bound = details?.policy.bindings[item.id] ?? [];
      const note = bound.length ? '정책 시나리오 · ' + bound.join(', ') : '연결된 정책 시나리오 없음';
      if (parts.binding.textContent !== note) parts.binding.textContent = note;
    }
    const status = !details ? '' : !live ? '이 실행 버전에서 실시간 전이를 보려면 프로토타입을 다시 만드세요.' :
      !last ? '현재 상태 · ' + stateLabel(actual) + ' (제출하면 갱신됩니다)' :
      '현재 상태 · ' + stateLabel(actual) + ' · 방금 ' + inputLabels[last.inputClass] + ' 제출 (' + stateLabel(last.from) + ' → ' + stateLabel(last.to) + ')' +
      (session.actualCase ? '' : ' · 연결된 검수 사례 없음');
    if (ui['workflow-actual'].textContent !== status) ui['workflow-actual'].textContent = status;
    const policy = details?.policy;
    const bindings = policy ? Object.values(policy.bindings).some(list => list.length) : false;
    ui['workflow-binding-note'].textContent = !policy ? '현재 정책 버전과 연결된 Gherkin을 확인할 수 없습니다.' : bindings ? '' :
      '이 정책에는 사례 연결 태그(@workflow-empty 등)가 없습니다. 시나리오와 사례는 자동으로 연결하지 않습니다.';
    ui['workflow-gherkin'].hidden = !policy;
    if (policy && ui['workflow-gherkin-source'].dataset.digest !== details.draftDigest) {
      ui['workflow-gherkin-source'].textContent = policy.source;
      ui['workflow-gherkin-source'].dataset.digest = details.draftDigest;
    }
  }

  function workflowCaseText(flags) {
    if (typeof flags === 'string') return flags;
    return (flags?.error ? '이름 오류 표시' : '이름 오류 미표시') + ' · ' +
      (flags?.complete ? '신청 완료 표시' : '신청 완료 미표시');
  }

  function renderWorkflowDialog() {
    if (!prototypeDialog) return;
    const { conversationId, prototypeId, preview, loaded, error } = prototypeDialog;
    ui['workflow-prototype-frame'].setAttribute('aria-busy', String(!loaded));
    const entry = workspaceState.state.conversations?.[conversationId];
    if (!entry) return;
    const prototype = preview ? entry.prototypeProposal : entry.prototypeReceipt;
    const report = preview ? undefined : workflowVerification(entry);
    const isApproved = Boolean(entry.screenReceipt && policyCommands.approved(entry.screenReceipt.id));
    const current = prototype?.id === prototypeId && (preview ? entry.prototypeProposalCurrent !== false : entry.prototypeCurrent !== false);
    ui['workflow-dialog-title'].textContent = prototype?.title ?? entry.screenReceipt?.title ?? '프로토타입';
    const policyDigest = preview ? prototype?.draftDigest : (report?.version.draftDigest ?? work(entry.screenReceipt?.id).draft?.digest);
    const version = (preview ? prototype?.artifact : report?.version.artifact) ?? prototypeId.replace(/^proto-/, '');
    ui['workflow-dialog-meta'].textContent = '합성 동작 · ' + (preview ? '등록 전' : '실행 버전 ' + version.slice(0, 8)) +
      (policyDigest ? ' · 정책 ' + policyDigest.slice(0, 8) : '');
    ui['workflow-run-status'].textContent = error || (!current ? '이 실행 버전이 변경됐습니다.' :
      !loaded ? '프로토타입을 불러오는 중입니다.' : preview ? (isApproved ? '등록 후 사례별 검수를 실행합니다.' : '등록과 공식 검수는 정책 승인 후 가능합니다.') :
      activity.busy ? '프로토타입에서 사례를 실행하거나 저장 중입니다.' :
      report ? [prototypeObservationStatus(report), '사례 ' + report.cases.length + '/' + workflowCases.length,
        report.at && formatReviewTime(report.at)].filter(Boolean).join(' · ') : workflowPrototypeStatus(entry));
    ui['register-workflow-prototype'].hidden = !preview;
    ui['register-workflow-prototype'].disabled = !current || !isApproved || !loaded || activity.busy;
    ui['verify-workflow-prototype'].hidden = preview;
    ui['verify-workflow-prototype'].disabled = !current || !loaded || activity.busy || !isApproved;
    ui['reset-workflow-prototype'].disabled = !current || !loaded || activity.busy;
    renderWorkflowMachine();
  }

  function workflowPrototypeUrl(session) {
    // Each navigation gets its own channel; events from an earlier page can never match it.
    session.channel = [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('');
    session.actual = 'input';
    session.actualCase = undefined;
    session.last = undefined;
    session.lastSeq = 0;
    return projectUrl('/frame?' + new URLSearchParams({ workflow: session.conversationId, prototype: session.prototypeId, channel: session.channel }));
  }

  function openWorkflowPrototype(entry, preview = false) {
    const candidate = preview ? entry.prototypeProposal : entry.prototypeReceipt;
    if (!candidate) return;
    prototypeDialog = { conversationId: entry.id, prototypeId: candidate.id, preview, loaded: false, trigger: document.activeElement, selected: 'empty' };
    ui['workflow-prototype-frame'].src = workflowPrototypeUrl(prototypeDialog);
    const dialog = ui['workflow-prototype-dialog'];
    if (!dialog.open) dialog.showModal();
    renderWorkflowDialog();
    ui['close-workflow-dialog'].focus();
  }

  function observeWorkflowCases(session) {
    const source = ui['workflow-prototype-frame'].contentWindow;
    const runId = crypto.randomUUID();
    const channel = session.channel;
    const live = workflowPrototypeDetails(session)?.live;
    return new Promise((resolve, reject) => {
      const controller = new AbortController();
      const cleanup = () => {
        clearTimeout(timer);
        controller.abort();
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error('프로토타입이 응답하지 않았습니다. 처음부터 실행해 다시 검수하세요.'));
      }, 7000);
      window.addEventListener('message', event => {
        if (event.source !== source || event.origin !== 'null' || event.data?.type !== 'policy-canvas:prototype-verification' ||
            event.data.runId !== runId || !Array.isArray(event.data.observations) ||
            (live && event.data.channel !== channel)) return;
        cleanup();
        if (prototypeDialog !== session || session.channel !== channel) reject(new Error('실행이 바뀌었습니다.'));
        else resolve(event.data.observations);
      }, { signal: controller.signal });
      source.postMessage({ type: 'policy-canvas:verify-prototype', runId, channel }, '*');
    });
  }

  function cancelWorkflowPolicy() {
    workflowPolicyEditor = undefined;
    composerCommands.renderComposer();
    ui['edit-workflow-policy'].focus();
  }

  function submitWorkflowPolicy(source) {
    const entry = conversationsCommands.currentConversation();
    if (entry?.id !== workflowPolicyEditor) return;
    void shellCommands.perform('정책 원문을 저장하고 있습니다.', async () => {
      await changeWorkflow(entry, 'save-policy', { source });
      workflowPolicyEditor = undefined;
      notice('정책 원문을 저장했습니다.');
    });
  }

  function mount() {
    ui['workflow-toggle'].addEventListener('click', () => {
      const entry = conversationsCommands.currentConversation();
      if (!entry) return;
      workflowPanels.set(entry.id, true);
      composerCommands.renderComposer();
      ui['workflow-title'].focus({ preventScroll: true });
    });

    ui['workflow-collapse'].addEventListener('click', () => {
      const entry = conversationsCommands.currentConversation();
      if (!entry) return;
      workflowPanels.set(entry.id, ui['workflow-details'].hidden);
      composerCommands.renderComposer();
    });

    ui['workflow-next'].addEventListener('click', () => {
      const entry = conversationsCommands.currentConversation();
      if (!entry) return;
      const { action } = ui['workflow-next'].dataset;
      if (action === 'review-screen') {
        ui['screen-authoring-card'].scrollIntoView({ block: 'nearest' });
        ui['register-authored-screen'].focus({ preventScroll: true });
      } else if (action === 'review-policy') location.assign(workflowDraftLink(entry.screenReceipt.id));
      else if (action === 'preview-prototype' || action === 'run-prototype') openWorkflowPrototype(entry, action === 'preview-prototype');
      else prepareWorkflow(entry, action);
    });

    ui['workflow-preview-early'].addEventListener('click', () => {
      const entry = conversationsCommands.currentConversation();
      if (!entry) return;
      if (entry.prototypeProposal && entry.prototypeProposalCurrent !== false) openWorkflowPrototype(entry, true);
      else prepareWorkflow(entry, 'prepare-prototype');
    });

    ui['open-workflow-policy-document'].addEventListener('click', event => {
      const policy = conversationsCommands.currentConversation()?.workflowPolicy;
      if (policy) reviewCommands.openPolicyDocument(policy.title, policy.source, event.currentTarget);
    });

    ui['edit-workflow-policy'].addEventListener('click', () => {
      const entry = conversationsCommands.currentConversation();
      if (!entry?.workflowPolicy) return;
      workflowPolicyEditor = entry.id;
      policyEditor.setSource(entry.workflowPolicy.source);
      composerCommands.renderComposer();
      policyEditor.focus();
    });

    window.addEventListener('message', event => {
      const session = prototypeDialog;
      if (!session?.loaded || event.source !== ui['workflow-prototype-frame'].contentWindow || event.origin !== 'null' ||
          workflowPrototypeDetails(session)?.live !== true) return;
      const change = parseStateEvent(event.data, session.channel);
      // Only the next event of the current page, starting from the state we already show.
      if (!change || change.seq !== session.lastSeq + 1 || change.from !== session.actual) return;
      session.actualCase = workflowCaseForTransition(change, session.last)?.id;
      if (session.actualCase) session.selected = session.actualCase;
      session.lastSeq = change.seq;
      session.actual = change.to;
      session.last = change;
      renderWorkflowMachine();
    });

    ui['run-workflow-prototype'].addEventListener('click', () => {
      const entry = workflowForScreen(navigationState.selected);
      if (entry) openWorkflowPrototype(entry);
    });

    ui['close-workflow-dialog'].addEventListener('click', () => ui['workflow-prototype-dialog'].close());

    ui['workflow-prototype-dialog'].addEventListener('close', () => {
      const trigger = prototypeDialog?.trigger;
      prototypeDialog = undefined;
      ui['workflow-prototype-frame'].removeAttribute('src');
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    });

    ui['workflow-prototype-frame'].addEventListener('load', () => {
      if (!prototypeDialog) return;
      prototypeDialog.loaded = true;
      renderWorkflowDialog();
    });

    ui['reset-workflow-prototype'].addEventListener('click', () => {
      if (!prototypeDialog) return;
      const frame = ui['workflow-prototype-frame'];
      prototypeDialog.loaded = false;
      prototypeDialog.error = '';
      frame.src = workflowPrototypeUrl(prototypeDialog);
      renderWorkflowDialog();
    });

    ui['register-workflow-prototype'].addEventListener('click', () => {
      const session = prototypeDialog;
      const entry = workspaceState.state.conversations?.[session?.conversationId];
      if (!entry) return;
      session.error = '';
      void shellCommands.perform('', async () => {
        try {
          await changeWorkflow(entry, 'register-prototype', { prototypeId: session.prototypeId });
          if (prototypeDialog === session) {
            session.preview = false;
            const receipt = workspaceState.state.conversations[entry.id].prototypeReceipt;
            if (session.prototypeId !== receipt.id) {
              session.prototypeId = receipt.id;
              session.loaded = false;
              ui['workflow-prototype-frame'].src = workflowPrototypeUrl(session);
            }
          }
        } catch (error) { if (prototypeDialog === session) session.error = error.message; }
      }).then(() => {
        if (prototypeDialog !== session || session.preview) return;
        const verify = ui['verify-workflow-prototype'];
        (verify.disabled ? ui['close-workflow-dialog'] : verify).focus();
      });
    });

    ui['verify-workflow-prototype'].addEventListener('click', () => {
      const session = prototypeDialog;
      const entry = workspaceState.state.conversations?.[session?.conversationId];
      if (!entry) return;
      session.error = '';
      void shellCommands.perform('', async () => {
        try {
          const observations = await observeWorkflowCases(session);
          await changeWorkflow(entry, 'run-verification', { prototypeId: session.prototypeId, observations });
        } catch (error) { if (prototypeDialog === session) session.error = error.message; }
      });
    });
  }

  return {
    conversationWorkflow,
    mount,
    renderConversationWorkflow,
    usesStoryDiscussion,
    submitStory(entry) { prepareWorkflow(entry, 'draft-story'); },
    renderWorkflowDialog,
    renderWorkflowPrototypePanel,
    workflowConversationLink,
    workflowDraftLink,
    workflowForScreen,
    workflowPanels,
    workflowPrototypeStatus,
  };
}
