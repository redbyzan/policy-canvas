const ui = Object.fromEntries([...document.querySelectorAll('[id]')].map(element => [element.id, element]));
const board = ui['board-frame'];
const workspace = document.querySelector('.workspace');
const panels = ['screen', 'policy', 'ai'];
const frames = new Map();
const messageDrafts = new Map();
let state = { revision: 0, screens: {} };
let project;
let requestKey;
let selected;
let policyId;
let tab = 'screen';
let ready = false;
let busy = false;
let currentRun;
let reportedPass;
let noticeTimer;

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
  const response = await fetch(path, body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Policy-Session': requestKey },
    body: JSON.stringify({ revision: state.revision, frameId: selected, ...body }),
  } : undefined);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '요청이 완료되지 않았습니다.');
  return data;
}

function setProperties(open) {
  workspace.toggleAttribute('data-properties', open);
  ui['properties-toggle'].setAttribute('aria-expanded', String(open));
}

function openTab(next, reveal = true) {
  tab = next;
  for (const candidate of panels) {
    ui['panel-' + candidate].hidden = candidate !== next;
    ui['tab-' + candidate].setAttribute('aria-pressed', String(next === candidate));
  }
  if (reveal) setProperties(true);
  if (next === 'ai') ui.history.scrollTop = ui.history.scrollHeight;
}

function work(id = selected) { return state.screens[id] ?? { history: [] }; }

function approved(id = selected) {
  const value = work(id);
  return Boolean(value.draft && project?.artifact === value.draft.manifest.artifact &&
    (value.draft.manifest.frameId ?? 'layout') === id && value.approved?.digest === value.draft.digest);
}

function renderHistory() {
  const record = work();
  if (!record.history.length) {
    const intro = document.createElement('p');
    intro.className = 'intro';
    intro.textContent = '선택한 화면에서 바꿀 동작을 설명해 주세요.';
    ui.history.replaceChildren(intro);
    return;
  }
  ui.history.replaceChildren(...record.history.map(item => {
    const message = document.createElement('article');
    message.dataset.role = item.role;
    const label = document.createElement('b');
    label.textContent = item.role === 'user' ? '나' : 'Codex · ' + item.model;
    const content = document.createElement('p');
    content.textContent = item.text;
    message.append(label, content);
    return message;
  }));
  ui.history.scrollTop = ui.history.scrollHeight;
}

function setPolicy(id) {
  policyId = id;
  const policy = frames.get(selected)?.policies.find(value => value.id === id);
  ui['policy-read'].hidden = !policy;
  ui['policy-doc-title'].textContent = policy?.title || '';
  ui['policy-doc'].textContent = policy?.markdown || '';
  ui['policy-doc-intro'].textContent = policy?.markdown.split(/\r?\n/).find(line => line.trim() && !line.startsWith('#') && !line.startsWith('`')) || '';
  ui['policy-raw'].open = false;
  for (const choice of ui['linked-policies'].querySelectorAll('button')) {
    choice.setAttribute('aria-pressed', String(choice.dataset.policyId === id));
  }
}

function renderFrame() {
  const frame = frames.get(selected);
  if (!frame) return;
  ui['screen-title'].textContent = frame.title;
  ui['screen-type'].textContent = frame.surface + ' · ' + frame.device;
  ui['screen-notes'].textContent = frame.notes;
  ui['screen-size'].textContent = frame.width + ' × ' + frame.height;
  ui['screen-version'].textContent = project.commit.slice(0, 9);
  const scenarios = frame.policies.flatMap(policy => policy.scenarios);
  ui.scenario.replaceChildren(...(scenarios.length ? scenarios.map(item => new Option(item.title, item.id)) :
    [new Option('등록된 검수 시나리오 없음', '')]));
  ui.scenario.disabled = !scenarios.length;
  ui['linked-policies'].replaceChildren(...frame.policies.map(rule => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = rule.title;
    button.dataset.policyId = rule.id;
    button.addEventListener('click', () => setPolicy(policyId === rule.id ? undefined : rule.id));
    return button;
  }));
  setPolicy(undefined);
  renderHistory();
  renderWork();
}

function renderWork() {
  const frame = frames.get(selected);
  const record = work();
  const draft = record.draft;
  const valid = draft && project?.artifact === draft.manifest.artifact;
  const confirmed = approved();
  const tested = confirmed && record.review?.digest === draft.digest;
  ui['open-policy'].disabled = !frame;
  ui['run-example'].disabled = !frame || !ui.scenario.value || busy;
  ui['write-with-ai'].disabled = !frame;
  ui['talk-send'].disabled = busy || !ready || !frame;
  ui['talk-propose'].disabled = busy || !ready || frame?.surface !== '일반 챗봇';
  ui['talk-propose'].title = frame?.surface === '일반 챗봇' ? '' : '시범 Gherkin 작성 범위는 일반 챗봇입니다.';
  ui['draft-content'].hidden = !draft;
  ui.source.textContent = draft?.source || '';
  ui['policy-status'].textContent = tested ? '검수 통과' : confirmed ? '승인됨' : valid ? '초안' : '제품 버전 변경';
  ui.previous.hidden = !record.previous;
  ui['previous-source'].textContent = record.previous || '';
  ui['review-note'].textContent = tested ? '같은 대화의 질문과 최종 답변을 확인했습니다.' : '';
  ui.approve.hidden = !valid || confirmed;
  ui.approve.disabled = busy;
  ui.review.hidden = !confirmed;
  ui.review.disabled = busy;
  ui['spec-components'].replaceChildren();
  const specifications = new Map((project?.components ?? []).filter(entry => entry.frames.includes(selected))
    .map(entry => [entry.title, entry.catalog]));
  if (draft) {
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
    .filter(([, item]) => item.draft).map(([id, item]) => [id, approved(id) ?
      (item.review?.digest === item.draft.digest ? '검수 통과' : '정책 승인') : '정책 초안'])) });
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
ui.message.addEventListener('input', () => messageDrafts.set(selected, ui.message.value));
ui['screens-toggle'].addEventListener('click', () => boardAction('workspace:screens'));
ui['zoom-out'].addEventListener('click', () => boardAction('workspace:zoom', { increment: -1 }));
ui['zoom-in'].addEventListener('click', () => boardAction('workspace:zoom', { increment: 1 }));
ui['fit-all'].addEventListener('click', () => boardAction('workspace:all'));
ui['fit-screen'].addEventListener('click', () => boardAction('workspace:focus'));
ui['properties-toggle'].addEventListener('click', () => setProperties(!workspace.hasAttribute('data-properties')));
ui['properties-close'].addEventListener('click', () => setProperties(false));
ui['open-policy'].addEventListener('click', () => openTab('policy'));
ui['write-with-ai'].addEventListener('click', () => { openTab('ai'); ui.message.focus({ preventScroll: true }); });
for (const panel of panels) ui['tab-' + panel].addEventListener('click', () => openTab(panel));

ui['run-example'].addEventListener('click', () => {
  setProperties(false);
  boardAction('workspace:example', { id: selected, scenario: ui.scenario.value });
  notice('선택한 프레임에서 프로토타입을 엽니다.');
});

ui.talk.addEventListener('submit', event => {
  event.preventDefault();
  const intent = event.submitter === ui['talk-propose'] ? 'propose' : 'chat';
  const frameId = selected;
  const text = ui.message.value.trim();
  if (!text && intent === 'chat') return ui.message.focus();
  void perform('Codex가 선택한 화면의 정책을 검토하고 있습니다.', async () => {
    state = await request('/api/dialogue', { text, intent, model: ui.model.value, frameId });
    if ((messageDrafts.get(frameId) ?? '').trim() === text) messageDrafts.delete(frameId);
    if (selected === frameId) {
      ui.message.value = messageDrafts.get(frameId) ?? '';
      renderHistory();
      if (intent === 'propose' && work().draft) openTab('policy');
    }
    notice(intent === 'propose' && work(frameId).draft ? '선택한 화면에 정책 초안을 연결했습니다.' : 'Codex 응답이 도착했습니다.');
  });
});

ui.approve.addEventListener('click', () => {
  const frameId = selected;
  void perform('선택한 화면의 정책을 승인하고 있습니다.', async () => {
    state = await request('/api/approve', { digest: work(frameId).draft.digest, frameId });
    notice('이 화면에 승인한 Gherkin을 연결했습니다.');
  });
});

ui.review.addEventListener('click', () => {
  const frameId = selected;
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

function select(id) {
  if (!frames.has(id) || id === selected) return;
  selected = id;
  ui.message.value = messageDrafts.get(id) ?? '';
  renderFrame();
  if (tab === 'ai') openTab('screen', false);
}

function compact(value) {
  document.body.toggleAttribute('data-compact', Boolean(value));
  if (!value) setProperties(false);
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

async function start() {
  ({ state, project, requestKey } = await request('/api/workspace'));
  ui['project-subtitle'].textContent = project?.name || '프로젝트 연결 대기';
  if (!project?.canvas) {
    ui['frame-empty'].textContent = '프로젝트의 캔버스 빌드를 연결해 주세요.';
  } else {
    board.hidden = false;
    board.src = '/canvas-board';
    ui['frame-empty'].hidden = true;
  }
  await loadModels();
}
start().catch(error => notice(error.message, true));
