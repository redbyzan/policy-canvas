import { isSuggestionKey, isVirtualSpace, suggestedComposerText, supportsSpaceAcceptance } from './composer-suggestion.js';

const ui = Object.fromEntries([...document.querySelectorAll('[id]')].map(element => [element.id, element]));
const board = ui['board-frame'];
const workspace = document.querySelector('.workspace');
const projectPath = /^\/p\/[a-z0-9-]+(?=\/|$)/.exec(location.pathname)?.[0] ?? '';
const projectUrl = path => projectPath + path;
let lastScreenKey;
const portraitTouch = matchMedia('(orientation: portrait) and (pointer: coarse) and (max-width: 1440px)');
const panels = ['screen', 'policy', 'ai'];
const frames = new Map();
const messageDrafts = new Map();
const acceptedSuggestions = new Map();
const allowSpaceForSuggestion = supportsSpaceAcceptance(navigator);
const defaultMessageGuide = '이 화면에서 정할 동작을 설명해 주세요.';
let messageGuide = defaultMessageGuide;
let composing = false;
const historyPositions = new Map();
const dialogueErrors = new Map();
const unreadResponses = new Set();
const policies = new Map();
const referenceFrames = new Map();
const revisionBases = new Map();
let state = { revision: 0, screens: {} };
let project;
let requestKey;
let selected;
let target;
let policyId;
let candidateId;
let reviewMode = 'changes';
let reviewFrame;
let inspection;
let inspectionFailure;
let tab = 'screen';
let ready = false;
let busy = false;
let currentRun;
let reportedPass;
let noticeTimer;
let verifiedDevice = false;
let boardTimer;
let boardReopening = false;
let editingFrame;
let dialoguePending;

function boardAction(type, detail = {}) {
  board.contentWindow?.postMessage({ type, ...detail }, location.origin);
}

function notice(text, error = false, linger = false) {
  clearTimeout(noticeTimer);
  ui.notice.textContent = text;
  ui.notice.classList.toggle('error', error);
  ui.notice.hidden = !text;
  if (text && !linger) noticeTimer = setTimeout(() => { ui.notice.hidden = true; }, 4500);
}

async function request(path, body) {
  const response = await fetch(projectUrl(path), body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Policy-Session': requestKey },
    body: JSON.stringify({ revision: state.revision, frameId: selected, ...body }),
  } : undefined);
  if (response.status === 401) throw new Error('이 브라우저에서 기기를 다시 연결해 주세요.');
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '요청이 완료되지 않았습니다.');
  return data;
}

function setProperties(open) {
  if (!open && tab === 'ai' && workspace.hasAttribute('data-properties')) saveHistoryPosition();
  if (!open && workspace.hasAttribute('data-source-focus')) setSourceFocus(false);
  workspace.toggleAttribute('data-properties', open);
  updatePanelControls();
}

function updatePanelControls() {
  const compactCanvas = document.body.hasAttribute('data-compact');
  const expanded = workspace.hasAttribute('data-properties');
  ui['ai-toggle'].setAttribute('aria-expanded', String(tab === 'ai' && (!compactCanvas || expanded)));
  ui['properties-toggle'].setAttribute('aria-expanded', String(tab !== 'ai' && expanded));
}

function updatePanelHeading() {
  const frame = frames.get(tab === 'screen' ? selected : policyTarget());
  ui['screen-title'].textContent = tab === 'ai' ? (reviewFrame ? '정책 검토' : 'AI 정책 대화') : frame?.title ?? '화면 속성';
  ui['screen-type'].textContent = frame ? frame.surface + ' · ' + frame.device : '';
  ui['screen-type'].hidden = tab === 'ai' || !frame;
}

function openTab(next, reveal = true) {
  if (tab === 'ai' && next !== 'ai') saveHistoryPosition();
  tab = next;
  if (next !== 'screen' && !target) target = selected;
  workspace.toggleAttribute('data-policy-work', tab !== 'screen');
  updatePanelHeading();
  for (const candidate of panels) {
    ui['panel-' + candidate].hidden = candidate !== next;
    ui['tab-' + candidate].setAttribute('aria-pressed', String(next === candidate));
  }
  if (reveal) setProperties(true);
  else updatePanelControls();
  renderWork();
  if (next === 'ai') {
    renderHistory();
    restoreHistoryPosition();
  }
}

function policyTarget() { return target ?? selected; }
function work(id = policyTarget()) { return state.screens[id] ?? { history: [] }; }
function framePolicies(id) {
  return [...(frames.get(id)?.policies ?? []), ...(work(id).links ?? [])];
}

function currentDraft(id = policyTarget()) {
  const draft = work(id).draft;
  if (!project || !draft || (draft.manifest.frameId ?? 'layout') !== id) return false;
  const frame = frames.get(id);
  if (draft.manifest.interaction === 'document-review') {
    return Boolean(frame && draft.manifest.artifact === (frame.artifact || project.artifact) &&
      draft.manifest.commit === (frame.commit || project.commit));
  }
  return project.artifact === draft.manifest.artifact && (!draft.manifest.commit || draft.manifest.commit === project.commit);
}

function approved(id = policyTarget()) {
  const record = work(id);
  return currentDraft(id) && record.approved?.digest === record.draft.digest;
}

function historyAtEnd() {
  return ui.history.scrollHeight - ui.history.clientHeight - ui.history.scrollTop < 44;
}

function saveHistoryPosition() {
  if (!policyTarget() || !ui.history.clientHeight) return;
  historyPositions.set(policyTarget(), historyAtEnd() ? null : ui.history.scrollTop);
}

function restoreHistoryPosition() {
  const frame = policyTarget();
  requestAnimationFrame(() => {
    if (policyTarget() === frame && tab === 'ai') ui.history.scrollTop = historyPositions.get(frame) ?? ui.history.scrollHeight;
  });
}

function renderHistory() {
  const id = policyTarget();
  const { history } = work(id);
  const pending = dialoguePending?.frameId === id ? dialoguePending.text : undefined;
  const failure = dialogueErrors.get(id)?.unrestoredText;
  const messages = [...history];
  if (failure) messages.push({ role: 'user', text: failure, failed: true });
  if (pending) messages.push({ role: 'user', text: pending, pending: true });
  if (!messages.length) {
    const intro = document.createElement('p');
    intro.className = 'intro';
    intro.textContent = '어떤 상황에서 어떤 동작을 해야 하는지 알려 주세요.';
    ui.transcript.replaceChildren(intro);
    return;
  }
  ui.transcript.replaceChildren(...messages.map(item => {
    const message = document.createElement('article');
    message.dataset.role = item.role;
    message.toggleAttribute('data-pending', Boolean(item.pending));
    if (item.role === 'user') message.setAttribute('aria-label', '보낸 메시지');
    if (item.failed || item.role === 'assistant') {
      const label = document.createElement('b');
      label.textContent = item.failed ? '응답 확인 실패' : 'Codex · ' + item.model;
      message.append(label);
    }
    const content = document.createElement('p');
    content.textContent = item.text;
    message.append(content);
    return message;
  }));
}

function renderLatestResponse() {
  ui['latest-response'].hidden = !unreadResponses.has(policyTarget());
}

ui.history.addEventListener('scroll', () => {
  if (historyAtEnd() && unreadResponses.delete(policyTarget())) renderLatestResponse();
}, { passive: true });
ui['latest-response'].addEventListener('click', () => {
  const id = policyTarget();
  unreadResponses.delete(id);
  historyPositions.set(id, null);
  restoreHistoryPosition();
  renderLatestResponse();
});

function composerSuggestion() {
  if (tab !== 'ai' || busy || reviewFrame || ui.message.value) return;
  const id = policyTarget();
  const history = work(id).history;
  if (acceptedSuggestions.get(id) !== history.length) {
    return suggestedComposerText(frames.get(id), history);
  }
}

function acceptComposerSuggestion(event) {
  if (composing) return false;
  const text = composerSuggestion();
  if (!text) return false;
  event.preventDefault();
  acceptedSuggestions.set(policyTarget(), work().history.length);
  ui.message.value = text;
  ui.message.setSelectionRange(text.length, text.length);
  ui.message.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}

function renderComposer() {
  const frameId = policyTarget();
  const frame = frames.get(frameId);
  const record = work();
  const { draft } = record;
  const confirmed = approved();
  const valid = currentDraft();
  const reviewing = Boolean(draft && reviewFrame === frameId);
  const pending = dialoguePending?.frameId === frameId && dialoguePending;
  const error = dialogueErrors.get(frameId);
  ui['tab-ai'].textContent = ui['ai-toggle'].textContent = reviewing ? '정책 검토' : 'AI 대화';
  ui['ai-toggle'].disabled = !frame;
  ui['talk-send'].disabled = busy || !ready || !frame || !ui.message.value.trim();
  const suggestion = composerSuggestion();
  ui.message.placeholder = suggestion || messageGuide;
  ui['suggestion-hint'].hidden = !suggestion;
  ui['suggestion-hint'].textContent = suggestion
    ? (allowSpaceForSuggestion ? '제안 입력 · 스페이스' : '제안 입력 · Tab 또는 →') : '';
  ui['ai-progress'].hidden = !pending && !error;
  ui['ai-progress'].classList.toggle('error', Boolean(error));
  ui['ai-progress'].textContent = error?.message || (pending?.intent === 'propose' ? 'Gherkin 초안을 작성하고 있습니다.' : 'Codex가 답변하고 있습니다.');
  renderLatestResponse();
  ui['talk-propose'].hidden = record.history.at(-1)?.draftReady !== true;
  ui['talk-propose'].disabled = busy || !ready || !frame;
  ui['talk-propose'].textContent = draft ? '수정 초안 작성' : 'Gherkin 초안 작성';
  const recommendation = policies.get(record.history.at(-1)?.recommendedPolicyId);
  ui['ai-recommendation'].hidden = !recommendation;
  ui['ai-recommendation-title'].textContent = recommendation?.title ?? '';
  ui['panel-ai'].toggleAttribute('data-reviewing', reviewing);
  ui['ai-model-row'].hidden = ui.history.hidden = ui.talk.hidden = reviewing;
  ui['ai-draft'].hidden = !reviewing;
  ui['open-ai-draft'].hidden = !draft;
  ui['open-ai-draft'].disabled = busy;
  ui['open-ai-draft'].textContent = confirmed ? '승인 원문 검토' : '초안 검토';
  const inspected = inspectionFor(frameId);
  const base = draft?.base ?? (record.previous ? { markdown: record.previous } : null);
  ui['ai-draft-title'].textContent = draft?.title ?? '';
  ui['ai-draft-version'].textContent = draft?.digest ? '원문 버전 ' + draft.digest.slice(0, 8) : '';
  ui['ai-draft-source'].textContent = inspected?.source ?? (confirmed || !valid ? draft?.source ?? '' : '');
  ui['ai-draft-status'].textContent = confirmed ? 'Gherkin 승인됨' : valid ? 'Gherkin 초안' : '제품 버전 변경';
  ui['ai-draft-base'].hidden = !base;
  ui['ai-draft-base-title'].textContent = base?.title ? '수정 기준 · ' + base.title : '직전 원문';
  ui['ai-draft-base-source'].textContent = base?.markdown ?? '';
  const before = new Set(base?.markdown.split(/\r?\n/).map(line => line.trim().replace(/^-\s+/, '')) ?? []);
  ui['ai-draft-diff'].textContent = draft?.source.split('\n').map(line => line.trim())
    .filter(line => /^(조건|만일|그러면|그리고) /.test(line) && !before.has(line))
    .map(line => '+ ' + line).join('\n') || '검수 단계의 문구가 같습니다.';
  for (const mode of ['changes', 'source', 'preview']) {
    ui['ai-show-' + mode].setAttribute('aria-pressed', String(mode === reviewMode));
  }
  ui['ai-draft-changes'].hidden = reviewMode !== 'changes';
  const sourceSelected = reviewMode === 'source';
  const sourceUnavailable = valid && !confirmed && !inspected;
  const failure = inspectionFailure?.frameId === frameId && inspectionFailure;
  const sourceFailed = failure?.digest === draft?.digest && failure?.revision === state.revision;
  ui['ai-draft-source'].hidden = !sourceSelected || sourceUnavailable;
  ui['ai-source-feedback'].hidden = !reviewing || !sourceSelected || !sourceUnavailable;
  ui['ai-source-message'].textContent = sourceFailed ? failure.message
    : busy ? 'Gherkin 원문을 불러오는 중입니다.' : '승인할 Gherkin 원문을 불러오세요.';
  ui['retry-ai-source'].hidden = busy;
  const canExpandSource = tab === 'ai' && reviewing && sourceSelected && !sourceUnavailable && ui['ai-draft-source'].textContent;
  ui['ai-source-expand'].hidden = !canExpandSource;
  if (!canExpandSource && workspace.hasAttribute('data-source-focus')) setSourceFocus(false);
  ui['ai-preview-actions'].hidden = reviewMode !== 'preview';
  const baseRule = policies.get(draft?.base?.id);
  const nearby = [frameId, ...(referenceFrames.get(frameId) ?? [])];
  const baseScenario = baseRule?.scenarios.find(candidate => nearby.includes(candidate.frameId)) ?? baseRule?.scenarios[0];
  ui['ai-run-base'].hidden = !baseScenario;
  ui['ai-run-base'].dataset.scenario = baseScenario?.id ?? '';
  ui['ai-run-base'].dataset.frameId = baseScenario?.frameId ?? '';
  ui['ai-revise'].disabled = busy || !frame;
  ui['ai-approve'].hidden = !valid || confirmed;
  ui['ai-approve'].disabled = busy || !inspected;
  ui['ai-approval-hint'].hidden = !valid || confirmed || Boolean(inspected);
  ui['ai-approval-hint'].textContent = sourceFailed
    ? '원문을 다시 불러온 뒤 승인하세요.' : '승인하려면 Gherkin 원문을 먼저 여세요.';
  const revisionBase = revisionBases.get(frameId);
  ui['revision-base'].hidden = !revisionBase;
  ui['revision-base-name'].textContent = revisionBase?.title ?? '';
}

function setDraftReview(open) {
  if (open) saveHistoryPosition();
  reviewFrame = open ? policyTarget() : undefined;
  updatePanelHeading();
  renderComposer();
  if (open) ui['ai-draft-title'].focus({ preventScroll: true });
  else restoreHistoryPosition();
}

function setSourceFocus(expanded) {
  workspace.toggleAttribute('data-source-focus', expanded);
  ui['ai-source-expand'].setAttribute('aria-expanded', String(expanded));
  ui['ai-source-expand'].textContent = expanded ? '캔버스와 함께 보기' : '원문 확대';
}

function activePolicy(id) {
  const record = work(id);
  const accepted = approved(id) ? record.draft : record.active?.draft;
  if (accepted) return { id: 'workspace:approved', title: accepted.title, markdown: accepted.source, scenarios: [] };
}

function inspectionFor(id = policyTarget()) {
  if (inspection && inspection.frameId === id && inspection.revision === state.revision &&
      inspection.digest === work(id).draft?.digest) return inspection;
}

function renderContext() {
  const id = policyTarget();
  const refs = referenceFrames.get(id) ?? [];
  ui['work-context'].hidden = tab === 'screen' || !id;
  ui['ai-target-name'].textContent = frames.get(id)?.title ?? '';
  ui['selection-actions'].hidden = selected === id || !selected;
  ui['other-selection'].textContent = frames.get(selected)?.title ?? '';
  ui['add-reference'].disabled = refs.includes(selected) || refs.length >= 5;
  ui['switch-target'].disabled = busy;
  ui['reference-list'].replaceChildren(...refs.map(ref => {
    const name = frames.get(ref).title;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name + ' ×';
    button.setAttribute('aria-label', name + ' 참고 제거');
    button.addEventListener('click', () => {
      referenceFrames.set(id, refs.filter(item => item !== ref));
      renderWork();
    });
    return button;
  }));
  boardAction('workspace:context', { target: tab === 'screen' ? null : id, references: refs });
}

function policySummary(policy) {
  return policy?.markdown.split(/\r?\n/).find(line => line.trim() && !/^[#`@-]/.test(line)) || '';
}

function setPolicy(id) {
  if (policyId !== id) ui['policy-raw'].open = false;
  policyId = id;
  const policy = framePolicies(policyTarget()).find(value => value.id === id) ??
    (id === 'workspace:approved' ? activePolicy(policyTarget()) : undefined);
  ui['policy-read'].hidden = !policy;
  ui['policy-doc-title'].textContent = policy?.title || '';
  ui['policy-doc'].textContent = policy?.markdown || '';
  ui['policy-doc-intro'].textContent = policySummary(policy);
  ui['policy-raw-title'].textContent = policy?.status === '등록 정책' ? '저장소 등록 원문' : '승인 원문';
  ui['policy-doc-source'].hidden = !policy?.source;
  ui['policy-doc-source'].textContent = policy?.source ?? '';
  ui['revise-policy'].disabled = !policy || busy;
  const scenarios = policy?.scenarios ?? [];
  ui['policy-scenarios'].hidden = !scenarios.length;
  ui['policy-scenarios'].replaceChildren(...scenarios.map(scenario => {
    const action = document.createElement('button');
    action.type = 'button';
    action.className = 'secondary';
    action.textContent = scenario.title;
    action.addEventListener('click', () => runExample(scenario.id, policyTarget()));
    return action;
  }));
  for (const choice of ui['linked-policies'].querySelectorAll('button')) {
    choice.setAttribute('aria-pressed', String(choice.dataset.policyId === id));
  }
}

function renderCandidates() {
  const targetId = policyTarget();
  const attached = new Set(framePolicies(targetId).map(policy => policy.id));
  const related = new Set([targetId, ...(referenceFrames.get(targetId) ?? [])].flatMap(id => frames.get(id)?.policyIds ?? []));
  const surface = frames.get(targetId)?.surface;
  const matchingSurface = new Set([...frames.values()].filter(frame => frame.surface === surface).flatMap(frame => frame.policyIds));
  const recommended = work().history.at(-1)?.recommendedPolicyId;
  const search = ui['policy-search'].value.trim().normalize('NFC').toLowerCase();
  const score = policy => (policy.id === recommended ? 4 : related.has(policy.id) ? 3 : matchingSurface.has(policy.id) ? 2 : 0);
  const results = [...policies.values()].filter(policy => !attached.has(policy.id) && (search ?
    (policy.title + ' ' + policy.markdown).normalize('NFC').toLowerCase().includes(search) : score(policy) > 0))
    .sort((left, right) => score(right) - score(left)).slice(0, search ? 20 : 4);
  ui['policy-matches'].replaceChildren(...results.map(policy => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = policy.title;
    button.setAttribute('aria-pressed', String(policy.id === candidateId));
    button.addEventListener('click', () => {
      if (candidateId !== policy.id) ui['candidate-raw'].open = false;
      candidateId = policy.id;
      renderCandidates();
    });
    return button;
  }));
  const policy = policies.get(candidateId);
  ui['policy-no-matches'].hidden = Boolean(results.length || policy);
  ui['candidate-detail'].hidden = !policy || attached.has(candidateId);
  ui['candidate-title'].textContent = policy?.title ?? '';
  ui['candidate-intro'].textContent = policySummary(policy);
  ui['candidate-source'].textContent = policy?.markdown ?? '';
  ui['link-existing'].disabled = busy || !policy || !targetId;
}

function renderPolicy() {
  const id = policyTarget();
  const links = framePolicies(id);
  const accepted = activePolicy(id);
  if (accepted) links.push(accepted);
  ui['linked-policies'].replaceChildren(...links.map(rule => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = rule.title;
    button.dataset.policyId = rule.id;
    button.addEventListener('click', () => setPolicy(policyId === rule.id ? undefined : rule.id));
    return button;
  }));
  setPolicy(policyId);
  renderCandidates();
}

function renderFrame() {
  const frame = frames.get(selected);
  if (!frame) return;
  updatePanelHeading();
  ui['screen-notes'].textContent = frame.notes;
  ui['screen-size'].textContent = frame.width + ' × ' + frame.height;
  ui['screen-version'].textContent = (frame.commit || project.commit).slice(0, 9);
  const scenarios = frame.policies.flatMap(policy => policy.scenarios);
  ui.scenario.replaceChildren(...(scenarios.length ? scenarios.map(item => new Option(item.title, item.id)) :
    [new Option('등록된 검수 시나리오 없음', '')]));
  ui.scenario.disabled = !scenarios.length;
  if (tab === 'ai') renderHistory();
  renderWork();
}

function renderWork() {
  const id = policyTarget();
  const frame = frames.get(id);
  const record = work();
  const draft = record.draft;
  const valid = currentDraft();
  const editing = Boolean(frame && editingFrame === id);
  const confirmed = approved();
  const tested = confirmed && record.review?.digest === draft.digest;
  const inspected = inspectionFor();
  const selectedWork = work(selected);
  const buttonLabel = target && target !== selected ? '작업 정책' :
    framePolicies(selected).length || activePolicy(selected) ? '정책 검수' : selectedWork.draft ? '정책 초안' : '정책 생성';
  for (const button of [ui['open-policy'], ui['screen-policy-action']]) {
    button.disabled = !selected;
    button.textContent = buttonLabel;
  }
  ui['screen-policy-action'].hidden = !selected;
  ui['no-linked-policy'].hidden = Boolean(framePolicies(id).length || activePolicy(id) || editing);
  ui['policy-editor'].hidden = !editing;
  ui['save-policy-draft'].disabled = busy;
  ui['edit-policy-draft'].hidden = !draft?.input || confirmed || editing;
  ui['run-example'].disabled = !selected || !ui.scenario.value || busy;
  ui['write-with-ai'].disabled = !frame;
  ui['write-manually'].disabled = !frame || busy;
  renderContext();
  renderPolicy();
  renderComposer();
  ui['draft-content'].hidden = !draft || editing;
  ui.source.hidden = !inspected && !confirmed && valid;
  ui.source.textContent = inspected?.source ?? (confirmed || !valid ? draft?.source ?? '' : '');
  ui['read-draft'].hidden = !valid || confirmed || Boolean(inspected);
  ui['read-draft'].disabled = busy;
  ui['policy-status'].textContent = tested ? '검수 통과' : confirmed ? '승인됨' : valid ? '초안' : '제품 버전 변경';
  ui.previous.hidden = !record.previous;
  ui['previous-source'].textContent = record.previous || '';
  ui['review-note'].textContent = tested ? '같은 대화의 질문과 최종 답변을 확인했습니다.' :
    draft && !valid ? '화면 빌드가 변경됐습니다. 현재 정책을 다시 검토해 주세요.' : '';
  const historyLink = ui['review-history'];
  historyLink.hidden = !(record.approved || record.active?.approved || record.approvalHistory?.length);
  historyLink.href = '/p/' + (projectPath.split('/')[2] || 'unad-agent') + '/settings#project-approvals';
  ui.approve.hidden = !valid || confirmed || editing;
  ui.approve.disabled = busy || !inspected;
  ui.review.hidden = !confirmed || draft.manifest.interaction !== 'send-and-complete';
  ui.review.disabled = busy;
  ui['spec-components'].replaceChildren();
  const specifications = new Map((project?.components ?? []).filter(entry => entry.frames.includes(selected))
    .map(entry => [entry.title, entry.catalog]));
  if (frames.get(selected)?.component) specifications.set('제품 컴포넌트', frames.get(selected).component);
  if (draft?.manifest?.token) {
    if (![...specifications.values()].includes(draft.manifest.component)) specifications.set('공용 컴포넌트', draft.manifest.component);
    specifications.set('디자인 토큰', draft.manifest.token);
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
  boardAction('workspace:state', { tags: Object.fromEntries(Object.entries(state.screens)
    .filter(([, item]) => item.draft || item.links?.length).map(([id, item]) => [id, approved(id) ?
      (item.review?.digest === item.draft.digest ? '검수 통과' : '정책 승인') :
      item.active || framePolicies(id).length ? '정책 연결' : '정책 초안'])) });
}

async function perform(text, action) {
  if (busy) return;
  busy = true;
  notice(text, false, true);
  renderWork();
  try { await action(); }
  catch (error) { notice(error.message, true); }
  finally { busy = false; renderWork(); recordReview(); }
}

async function loadModels(refresh = false) {
  ui.refresh.disabled = true;
  try {
    const data = await request('/api/models' + (refresh ? '?refresh=1' : ''));
    const statuses = {
      ready: 'Codex 연결됨', 'signed-out': 'Codex 로그인 필요', 'not-installed': 'Codex 설치 필요',
      'unsupported-account': 'ChatGPT 구독 로그인 필요', empty: '모델 없음', unavailable: 'Codex 연결 확인 필요',
    };
    ready = data.status === 'ready' && data.models.length > 0;
    const prior = localStorage.getItem('policy-canvas.model');
    const preferred = data.models.find(item => item.id === prior) || data.models.find(item => item.default) || data.models[0];
    ui.model.replaceChildren(...(ready ? data.models.map(model => new Option(model.label, model.id)) :
      [new Option(statuses[data.status] || '모델 연결 필요', '')]));
    if (preferred) ui.model.value = preferred.id;
    ui.model.disabled = !ready;
    renderWork();
  } finally { ui.refresh.disabled = false; }
}

ui.refresh.addEventListener('click', () => loadModels(true).catch(error => notice(error.message, true)));
ui.model.addEventListener('change', () => localStorage.setItem('policy-canvas.model', ui.model.value));
ui.message.addEventListener('input', () => {
  messageDrafts.set(policyTarget(), ui.message.value);
  renderComposer();
});
ui.message.addEventListener('compositionstart', () => { composing = true; });
ui.message.addEventListener('compositionend', () => { composing = false; });
ui.message.addEventListener('blur', () => { composing = false; });
ui.message.addEventListener('beforeinput', event => {
  if (isVirtualSpace(event, allowSpaceForSuggestion)) acceptComposerSuggestion(event);
});
ui.message.addEventListener('keydown', event => {
  if (isSuggestionKey(event, allowSpaceForSuggestion) && acceptComposerSuggestion(event)) return;
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
  if (matchMedia('(pointer: coarse)').matches) return;
  event.preventDefault();
  if (!ui['talk-send'].disabled) ui.talk.requestSubmit(ui['talk-send']);
});
ui['screens-toggle'].addEventListener('click', () => boardAction('workspace:screens'));
ui['zoom-out'].addEventListener('click', () => boardAction('workspace:zoom', { increment: -1 }));
ui['zoom-in'].addEventListener('click', () => boardAction('workspace:zoom', { increment: 1 }));
ui['fit-all'].addEventListener('click', () => boardAction('workspace:all'));
ui['fit-screen'].addEventListener('click', () => boardAction('workspace:focus'));
ui['properties-toggle'].addEventListener('click', () => {
  if (tab === 'ai') openTab('screen');
  else setProperties(!workspace.hasAttribute('data-properties'));
});
ui['properties-close'].addEventListener('click', () => setProperties(false));
function openDialogue() {
  openTab('ai');
  if (!ui.talk.hidden && !allowSpaceForSuggestion && !matchMedia('(pointer: coarse)').matches) {
    ui.message.focus({ preventScroll: true });
  }
}

ui['ai-toggle'].addEventListener('click', () => {
  if (ui['ai-toggle'].getAttribute('aria-expanded') !== 'true') return openDialogue();
  if (document.body.hasAttribute('data-compact')) setProperties(false);
  else openTab('screen', false);
});
function openEditor() {
  const frame = frames.get(policyTarget());
  if (!frame) return;
  if (editingFrame !== frame.id) {
    const input = work().draft?.input ?? { title: frame.title };
    for (const field of ui['policy-editor'].querySelectorAll('input')) field.value = input[field.name] ?? '';
    editingFrame = frame.id;
  }
  openTab('policy');
  renderWork();
  ui['policy-editor'].elements.namedItem('scenario').focus();
}

function openPolicyAction() {
  const frame = frames.get(policyTarget());
  if (!frame) return;
  openTab('policy');
  const links = framePolicies(frame.id);
  const rule = links.find(policy => policy.scenarios.length) ?? links[0] ?? activePolicy(frame.id);
  if (rule) {
    setPolicy(rule.id);
    ui['policy-raw'].open = true;
  }
}

for (const button of [ui['open-policy'], ui['screen-policy-action']]) button.addEventListener('click', openPolicyAction);
ui['edit-policy-draft'].addEventListener('click', openEditor);
ui['write-manually'].addEventListener('click', openEditor);
ui['policy-search'].addEventListener('input', () => {
  candidateId = undefined;
  renderCandidates();
});
ui['add-reference'].addEventListener('click', () => {
  const id = policyTarget();
  const refs = referenceFrames.get(id) ?? [];
  if (!selected || selected === id || refs.includes(selected) || refs.length >= 5) return;
  referenceFrames.set(id, [...refs, selected]);
  renderWork();
});
ui['switch-target'].addEventListener('click', () => {
  if (!selected || busy) return;
  saveHistoryPosition();
  target = selected;
  editingFrame = undefined;
  inspection = undefined;
  reviewFrame = undefined;
  reviewMode = 'changes';
  candidateId = undefined;
  setPolicy(undefined);
  ui['policy-search'].value = '';
  loadComposer();
  openTab(tab);
});
ui['ai-view-candidate'].addEventListener('click', () => {
  const id = work().history.at(-1)?.recommendedPolicyId;
  if (!policies.has(id)) return;
  if (framePolicies(policyTarget()).some(policy => policy.id === id)) {
    openTab('policy');
    setPolicy(id);
    ui['policy-read'].scrollIntoView({ block: 'nearest' });
    return;
  }
  candidateId = id;
  ui['candidate-raw'].open = false;
  openTab('policy');
  ui['candidate-detail'].scrollIntoView({ block: 'nearest' });
});
ui['link-existing'].addEventListener('click', () => {
  const frameId = policyTarget();
  const policy = policies.get(candidateId);
  if (!frameId || !policy) return;
  void perform('기존 정책을 연결하고 있습니다.', async () => {
    state = await request('/api/link-policy', { frameId, policyId: policy.id, digest: policy.digest });
    candidateId = undefined;
    setPolicy(policy.id);
    notice('이 화면에 기존 정책을 연결했습니다.');
  });
});
ui['revise-policy'].addEventListener('click', () => {
  const id = policyTarget();
  const base = framePolicies(id).find(policy => policy.id === policyId) ??
    (policyId === 'workspace:approved' ? activePolicy(id) : undefined);
  if (!base) return;
  revisionBases.set(id, base);
  reviewFrame = undefined;
  openTab('ai');
  messageGuide = '이 정책에서 바꿀 조건이나 기대 결과를 알려 주세요.';
  renderComposer();
  ui.message.focus({ preventScroll: true });
});
ui['clear-base'].addEventListener('click', () => {
  revisionBases.delete(policyTarget());
  renderComposer();
});
ui['cancel-policy-editor'].addEventListener('click', () => {
  editingFrame = undefined;
  renderWork();
});
ui['policy-editor'].addEventListener('submit', event => {
  event.preventDefault();
  const frameId = policyTarget();
  if (editingFrame !== frameId) return;
  const input = Object.fromEntries(new FormData(ui['policy-editor']));
  void perform('Gherkin 초안을 저장하고 있습니다.', async () => {
    state = await request('/api/draft', { frameId, input });
    if (editingFrame === frameId) editingFrame = undefined;
    notice('이 화면의 Gherkin 초안을 저장했습니다.');
  });
});
ui['write-with-ai'].addEventListener('click', () => {
  reviewFrame = undefined;
  openTab('ai');
  ui.message.focus({ preventScroll: true });
});
for (const panel of panels) {
  ui['tab-' + panel].addEventListener('click', () => panel === 'ai' ? openDialogue() : openTab(panel));
}

function runExample(scenario, id = selected) {
  if (!scenario || busy) return;
  setProperties(false);
  boardAction('workspace:example', { id, scenario });
  notice('선택한 프레임에서 프로토타입을 엽니다.');
}
ui['run-example'].addEventListener('click', () => runExample(ui.scenario.value));

function sendDialogue(intent) {
  const frameId = policyTarget();
  const model = ui.model.value;
  const draft = intent === 'chat' ? ui.message.value : '';
  const text = draft.trim();
  if (busy || !ready || !frameId || (intent === 'chat' && !text)) return;
  dialoguePending = { frameId, intent, text };
  dialogueErrors.delete(frameId);
  if (intent === 'chat') {
    messageDrafts.delete(frameId);
    ui.message.value = '';
    unreadResponses.delete(frameId);
    historyPositions.set(frameId, null);
    renderHistory();
  } else saveHistoryPosition();
  void perform('', async () => {
    restoreHistoryPosition();
    try {
      state = await request('/api/dialogue', { text, intent, model, frameId, references: referenceFrames.get(frameId),
        basePolicyId: revisionBases.get(frameId)?.id });
      if (policyTarget() === frameId && tab === 'ai') saveHistoryPosition();
      if (intent === 'chat' && historyPositions.get(frameId) != null) unreadResponses.add(frameId);
      if (policyTarget() === frameId && intent === 'propose' && work().draft) {
        editingFrame = undefined;
        reviewMode = 'changes';
      }
    } catch (error) {
      if (policyTarget() === frameId && tab === 'ai') saveHistoryPosition();
      const unrestoredText = draft && messageDrafts.get(frameId) ? draft : '';
      if (draft && !unrestoredText) {
        messageDrafts.set(frameId, draft);
        if (policyTarget() === frameId) ui.message.value = draft;
      }
      dialogueErrors.set(frameId, { message: error.message, unrestoredText });
    } finally {
      dialoguePending = undefined;
      if (policyTarget() === frameId && tab === 'ai') {
        renderHistory();
        restoreHistoryPosition();
      }
    }
  });
}

ui.talk.addEventListener('submit', event => {
  event.preventDefault();
  sendDialogue('chat');
});
ui['talk-propose'].addEventListener('click', () => sendDialogue('propose'));
ui['open-ai-draft'].addEventListener('click', () => {
  reviewMode = 'changes';
  ui['ai-draft-body'].scrollTop = 0;
  setDraftReview(true);
});
ui['close-ai-draft'].addEventListener('click', () => {
  setDraftReview(false);
  ui['open-ai-draft'].focus({ preventScroll: true });
});
function inspectDraft() {
  const frameId = policyTarget();
  const { draft } = work(frameId);
  if (busy || !draft || !currentDraft(frameId) || approved(frameId) || inspectionFor(frameId)) return;
  const inReview = tab === 'ai' && reviewFrame === frameId;
  const revision = state.revision;
  inspectionFailure = undefined;
  void perform('', async () => {
    try {
      const viewed = await request('/api/inspect-draft', { frameId, digest: draft.digest });
      inspection = { ...viewed, frameId, revision, digest: draft.digest };
    } catch (error) {
      if (!inReview) throw error;
      const message = error instanceof TypeError ? '연결을 확인한 뒤 원문을 다시 불러오세요.' : error.message;
      inspectionFailure = { frameId, revision, digest: draft.digest, message };
    }
  });
}
ui['read-draft'].addEventListener('click', inspectDraft);
ui['retry-ai-source'].addEventListener('click', inspectDraft);
ui['ai-source-expand'].addEventListener('click', () => {
  if (portraitTouch.matches) setSourceFocus(!workspace.hasAttribute('data-source-focus'));
});
portraitTouch.addEventListener('change', () => {
  if (portraitTouch.matches || !workspace.hasAttribute('data-source-focus')) return;
  setSourceFocus(false);
  ui['ai-show-source'].focus({ preventScroll: true });
});
addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !workspace.hasAttribute('data-source-focus')) return;
  setSourceFocus(false);
  ui['ai-source-expand'].focus({ preventScroll: true });
});
for (const mode of ['changes', 'source', 'preview']) {
  ui['ai-show-' + mode].addEventListener('click', () => {
    reviewMode = mode;
    renderComposer();
    ui['ai-draft-body'].scrollTop = 0;
    if (mode === 'source') inspectDraft();
  });
}
ui['ai-focus-target'].addEventListener('click', () => boardAction('workspace:show-screen', { id: policyTarget() }));
ui['ai-run-base'].addEventListener('click', () => {
  const { scenario, frameId } = ui['ai-run-base'].dataset;
  runExample(scenario, frameId);
});
ui['ai-revise'].addEventListener('click', () => {
  const id = policyTarget();
  const base = approved(id) ? activePolicy(id) : work(id).draft?.base;
  if (base) revisionBases.set(id, base);
  setDraftReview(false);
  messageGuide = '초안에서 수정할 부분을 적어 주세요.';
  renderComposer();
  ui.message.focus({ preventScroll: true });
});

function approveDraft() {
  const frameId = policyTarget();
  const digest = work(frameId).draft?.digest;
  const viewed = inspectionFor(frameId);
  if (!digest || !viewed) return;
  void perform('선택한 화면의 정책을 승인하고 있습니다.', async () => {
    state = await request('/api/approve', { digest, frameId, inspection: viewed.inspection });
    notice('이 화면에 승인한 Gherkin을 연결했습니다.');
  });
}

ui.approve.addEventListener('click', approveDraft);
ui['ai-approve'].addEventListener('click', approveDraft);

ui.review.addEventListener('click', () => {
  const frameId = policyTarget();
  void perform('선택한 화면에서 검수를 준비하고 있습니다.', async () => {
    currentRun = await request('/api/run', { frameId });
    setProperties(false);
    boardAction('workspace:run', { run: currentRun, sample: work(frameId).draft.manifest.sample });
    notice('프레임에서 검수 문장을 보내고 응답을 완료해 주세요.');
  });
});

function recordReview() {
  if (busy || !reportedPass || reportedPass !== currentRun?.token) return;
  const { token, frameId } = currentRun;
  reportedPass = undefined;
  void perform('프레임의 검수 결과를 저장하고 있습니다.', async () => {
    state = await request('/api/review', { token, frameId });
    notice('프레임 검수 통과. 정책과 검수 결과를 저장했습니다.');
  });
}

function loadComposer() {
  const id = policyTarget();
  ui.message.value = messageDrafts.get(id) ?? '';
  messageGuide = defaultMessageGuide;
}

function select(id) {
  if (!frames.has(id) || id === selected) return;
  selected = id;
  if (lastScreenKey) {
    try { localStorage.setItem(lastScreenKey, id); } catch { /* project stays usable without storage */ }
  }
  if (!target) loadComposer();
  renderFrame();
}

function compact(value) {
  document.body.toggleAttribute('data-compact', Boolean(value));
  if (!value) setProperties(false);
  else updatePanelControls();
}

board.addEventListener('load', () => boardAction('workspace:ping'));
addEventListener('message', event => {
  if (event.source !== board.contentWindow || event.origin !== location.origin) return;
  const item = event.data;
  switch (item?.type) {
    case 'board:ready':
      if (!Array.isArray(item.frames)) return;
      for (const frame of item.frames) frames.set(frame.id, frame);
      compact(item.compact);
      select(item.selected);
      ui.zoom.value = item.zoom || '—';
      break;
    case 'board:visible':
      clearTimeout(boardTimer);
      ui['frame-empty'].hidden = true;
      if (!verifiedDevice && location.hostname === 'canvas.reord.kr') {
        verifiedDevice = true;
        fetch('/_device/ready', { method: 'POST' }).catch(() => { verifiedDevice = false; });
      }
      break;
    case 'board:image-error':
      if (!ui['frame-empty'].hidden) canvasLoadError('첫 화면을 불러오지 못했습니다.');
      break;
    case 'board:compact': compact(item.compact); break;
    case 'board:zoom': ui.zoom.value = item.value; break;
    case 'board:selected': select(item.id); break;
    case 'board:screens': ui['screens-toggle'].setAttribute('aria-expanded', String(item.open)); break;
    case 'board:closed-run':
      if (currentRun?.token === item.token) currentRun = undefined;
      break;
    case 'board:pass':
      if (currentRun?.token === item.token) {
        reportedPass = item.token;
        recordReview();
      }
      break;
  }
});

function canvasLoadError(message) {
  clearTimeout(boardTimer);
  ui['frame-message'].textContent = message;
  ui['frame-retry'].hidden = false;
  ui['frame-empty'].hidden = false;
}

function openBoard(retry = false) {
  clearTimeout(boardTimer);
  ui['frame-message'].textContent = '제품 화면을 불러오고 있습니다.';
  ui['frame-retry'].hidden = true;
  ui['frame-empty'].hidden = false;
  const url = new URL(projectUrl('/canvas-board'), location.origin);
  let requested = new URLSearchParams(location.search).get('screen');
  if (!requested && lastScreenKey) {
    try { requested = localStorage.getItem(lastScreenKey); } catch { /* open the first screen */ }
  }
  if (/^[a-z0-9-]{1,100}$/.test(requested ?? '')) url.searchParams.set('screen', requested);
  if (retry) url.searchParams.set('retry', Date.now());
  board.src = url.href;
  board.hidden = false;
  boardTimer = setTimeout(() => canvasLoadError('캔버스 화면이 아직 열리지 않았습니다.'), 12000);
}

async function start(retry = false) {
  if (boardReopening) return;
  boardReopening = true;
  try {
    const snapshot = await request('/api/workspace');
    ({ state, project, requestKey } = snapshot);
    if (snapshot.projects?.length) {
      const select = ui['project-select'];
      const active = snapshot.projects.find(item => item.id === snapshot.activeProject);
      if (active) {
        lastScreenKey = 'policy-canvas.screen.' + active.id;
        select.replaceChildren(...snapshot.projects.map(item => new Option(item.name, item.id)));
        select.value = active.id;
        ui['project-repository'].hidden = !active.repository;
        if (active.repository) ui['project-repository'].href = 'https://github.com/' + active.repository;
        else ui['project-repository'].removeAttribute('href');
        ui['project-settings'].href = '/p/' + active.id + '/settings';
        ui['project-repository'].title = active.repository;
        ui['project-repository'].setAttribute('aria-label', active.name + ' 개발 요청 대상 저장소');
        ui['project-subtitle'].hidden = true;
        ui['project-switcher'].hidden = false;
      }
    }
    for (const policy of snapshot.policies ?? []) policies.set(policy.id, policy);
    ui['project-subtitle'].textContent = project?.inventory ?
      project.name + ' · 프레임 ' + project.inventory.total + '개' : project?.name || '프로젝트 연결 대기';
    if (project?.canvas) openBoard(retry);
    else canvasLoadError('프로젝트의 캔버스 화면을 불러오지 못했습니다.');
  } catch (error) {
    canvasLoadError(error.message);
  } finally {
    boardReopening = false;
  }
  if (!retry) await loadModels().catch(error => notice(error.message, true));
}
ui['frame-list'].href = projectUrl('/screens');
document.querySelector('.identity').href = projectUrl('/');
ui['project-select'].addEventListener('change', event => {
  if (/^[a-z0-9-]{1,64}$/.test(event.target.value)) location.assign('/p/' + event.target.value + '/');
});
ui['frame-retry'].addEventListener('click', () => start(true));
void start();
