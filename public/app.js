const element = id => document.getElementById(id);
const ui = Object.fromEntries(['presence', 'connection', 'model', 'refresh', 'history', 'talk', 'message',
  'talk-send', 'talk-propose', 'project-subtitle', 'zoom-out', 'zoom-reset', 'zoom-in', 'viewport',
  'frame-layout', 'frame-title', 'frame-tag', 'product-frame', 'frame-empty', 'frame-note',
  'policy-status', 'policy-empty', 'policy-content', 'policy-title', 'source', 'previous', 'previous-source',
  'step-approval', 'step-review', 'step-issue', 'approval-state', 'review-state', 'issue-state',
  'run-note', 'sample', 'approve', 'review', 'issue', 'issue-link', 'notice'].map(id => [id, element(id)]));

let state = { history: [] };
let project;
let requestKey;
let busy = false;
let ready = false;
let currentRun;
let zoom = 1;
let confirmationPending = false;

function notice(text, error = false) {
  ui.notice.textContent = text;
  ui.notice.classList.toggle('error', error);
}

async function request(path, body) {
  const result = await fetch(path, body ? {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Policy-Session': requestKey },
    body: JSON.stringify({ revision: state.revision, ...body }),
  } : undefined);
  const data = await result.json();
  if (!result.ok) throw new Error(data.error || '요청이 완료되지 않았습니다.');
  return data;
}

function showHistory() {
  if (!state.history.length) {
    const intro = document.createElement('p');
    intro.className = 'intro';
    intro.textContent = '일반 챗봇의 질문과 응답 정책을 정리합니다. 사용자가 어떤 결과를 봐야 하는지 설명해 주세요.';
    ui.history.replaceChildren(intro);
    return;
  }
  const messages = state.history.map(item => {
    const row = document.createElement('article');
    row.className = 'message';
    row.dataset.role = item.role;
    const who = document.createElement('b');
    who.textContent = item.role === 'user' ? '나' : 'Codex · ' + item.model;
    const text = document.createElement('p');
    text.textContent = item.text;
    row.append(who, text);
    return row;
  });
  ui.history.replaceChildren(...messages);
  ui.history.scrollTop = ui.history.scrollHeight;
}

function step(name, done, text, index) {
  const status = ui['step-' + name];
  status.textContent = done ? '✓' : String(index);
  status.classList.toggle('done', Boolean(done));
  ui[name + '-state'].textContent = text;
}

function update() {
  const { draft, approved, review, issue } = state;
  const sameProject = draft && project?.artifact === draft.manifest.artifact;
  const isApproved = sameProject && draft.digest === approved?.digest;
  const tested = isApproved && draft.digest === review?.digest;
  ui['talk-send'].disabled = busy || !ready;
  ui['talk-propose'].disabled = busy || !ready || !project;
  ui['policy-empty'].hidden = Boolean(draft);
  ui['policy-content'].hidden = !draft;
  ui['policy-status'].textContent = isApproved ? '승인됨' : draft ? (sameProject ? '검토 대기' : '제품 기준 변경') : '초안 대기';
  ui['policy-title'].textContent = draft?.title || '';
  ui.source.textContent = draft?.source || '';
  ui.previous.hidden = !state.previous;
  ui['previous-source'].textContent = state.previous || '';
  ui.approve.disabled = busy || !sameProject || isApproved;
  ui.review.disabled = busy || !isApproved;
  ui.issue.disabled = busy || !tested || Boolean(issue) || confirmationPending;
  step('approval', isApproved, isApproved ? '이 버전 승인 완료' : draft ? '오른쪽 원문을 검토해 주세요' : '검토할 초안 대기', 1);
  step('review', tested, tested ? '같은 대화의 질문과 최종 답변 확인' : currentRun ? '프레임에서 시나리오 실행 중' : '승인 후 시작', 2);
  step('issue', issue, issue ? 'GitHub 이슈 #' + issue.number : '검수 후 전송', 3);
  ui['issue-link'].hidden = !issue;
  if (issue) ui['issue-link'].href = issue.url;
  ui['run-note'].hidden = !currentRun || tested;
  ui.sample.textContent = draft?.manifest.sample || '';
}

function focusFrame(description, src) {
  ui['frame-title'].textContent = description;
  ui['product-frame'].src = src;
  ui['frame-tag'].textContent = src.includes('?') ? '시나리오 프레임' : '제품 렌더러';
}

async function perform(progress, action) {
  if (busy) return;
  busy = true;
  notice(progress);
  update();
  try { await action(); }
  catch (error) { notice(error.message, true); }
  finally { busy = false; update(); }
}

async function showModels(refresh = false) {
  ui.refresh.disabled = true;
  try {
    const value = await request('/api/models' + (refresh ? '?refresh=1' : ''));
    const statuses = {
      'ready': 'Mac Codex 연결됨',
      'signed-out': 'Codex 로그인이 필요합니다',
      'not-installed': 'Codex를 설치해 주세요',
      'unsupported-account': 'ChatGPT 구독 로그인이 필요합니다',
      'empty': '선택할 모델이 없습니다',
      'unavailable': 'Codex 상태를 다시 확인해 주세요',
    };
    ready = value.status === 'ready' && value.models.length > 0;
    ui.presence.classList.toggle('connected', ready);
    ui.connection.textContent = statuses[value.status] || 'Codex 확인 필요';
    const saved = localStorage.getItem('policy-canvas.model');
    const selected = value.models.find(model => model.id === saved) || value.models.find(model => model.default) || value.models[0];
    ui.model.replaceChildren(...(ready ? value.models.map(model => new Option('Codex · ' + model.label, model.id)) :
      [new Option('모델 연결 필요', '')]));
    if (selected) ui.model.value = selected.id;
    ui.model.disabled = !ready;
    update();
  } finally { ui.refresh.disabled = false; }
}

ui.model.addEventListener('change', () => localStorage.setItem('policy-canvas.model', ui.model.value));
ui.refresh.addEventListener('click', () => showModels(true).catch(error => notice(error.message, true)));

ui.talk.addEventListener('submit', event => {
  event.preventDefault();
  const propose = event.submitter === ui['talk-propose'];
  const intent = propose ? 'propose' : 'chat';
  const text = ui.message.value.trim();
  if (!text && !propose) return ui.message.focus();
  void perform(propose ? 'Codex가 Gherkin 초안을 작성하고 있습니다.' : 'Codex 응답을 기다리고 있습니다.', async () => {
    const old = state.draft?.digest;
    state = await request('/api/dialogue', { text, intent, model: ui.model.value });
    if (old !== state.draft?.digest && currentRun) {
      currentRun = undefined;
      focusFrame('기준 화면', '/frame');
    }
    ui.message.value = '';
    showHistory();
    notice(propose && state.draft ? 'Gherkin 원문을 검토해 주세요.' : 'Codex 응답이 도착했습니다.');
  });
});

ui.approve.addEventListener('click', () => void perform('Gherkin 원문을 승인하는 중입니다.', async () => {
  state = await request('/api/approve', { digest: state.draft.digest });
  notice('이 Gherkin 원문과 연결된 화면 명세를 승인했습니다.');
}));

ui.review.addEventListener('click', () => void perform('승인한 정책으로 검수 프레임을 만드는 중입니다.', async () => {
  currentRun = await request('/api/run', {});
  focusFrame('승인한 정책 검수', currentRun.frame);
  ui['frame-note'].textContent = '시나리오는 제품 프레임에서 직접 실행합니다.';
  notice('프레임에서 검수 문장을 보내고 응답을 완료해 주세요.');
}));

addEventListener('message', event => {
  if (!currentRun || confirmationPending || event.source !== ui['product-frame'].contentWindow ||
      event.origin !== 'null' || event.data?.type !== 'policy-canvas:pass' ||
      event.data.token !== currentRun.token) return;
  const token = currentRun.token;
  confirmationPending = true;
  void perform('프레임 검수 결과를 저장하고 있습니다.', async () => {
    try {
      state = await request('/api/review', { token });
      currentRun = undefined;
      ui['frame-note'].textContent = '같은 대화에서 질문과 최종 답변을 확인했습니다.';
      notice('프레임 검수 통과. GitHub 개발 요청을 보낼 수 있습니다.');
    } finally { confirmationPending = false; }
  });
});

ui.issue.addEventListener('click', () => void perform('비공개 GitHub 저장소에 개발 요청을 보내고 있습니다.', async () => {
  state = await request('/api/issue', {});
  notice('GitHub 개발 요청 #' + state.issue.number + '을 보냈습니다.');
}));

function resizeCanvas() {
  if (!project) return;
  const base = matchMedia('(max-width: 590px)').matches ? 410 : 960;
  const baseHeight = 690;
  const available = ui.viewport.clientWidth - 48;
  const scale = Math.max(.24, Math.min(1, Math.max(260, available) / base)) * zoom;
  const frame = ui['product-frame'];
  const clip = frame.parentElement;
  ui['frame-layout'].style.width = Math.round(base * scale) + 'px';
  clip.style.height = Math.round(baseHeight * scale) + 'px';
  frame.style.width = base + 'px';
  frame.style.height = baseHeight + 'px';
  frame.style.transformOrigin = 'left top';
  frame.style.transform = 'scale(' + scale + ')';
  ui['zoom-reset'].textContent = zoom === 1 ? '맞춤' : Math.round(scale * 100) + '%';
  ui['zoom-out'].disabled = zoom <= .6;
  ui['zoom-in'].disabled = zoom >= 1.8;
}
ui['zoom-out'].addEventListener('click', () => { zoom = Math.max(.6, zoom - .2); resizeCanvas(); });
ui['zoom-in'].addEventListener('click', () => { zoom = Math.min(1.8, zoom + .2); resizeCanvas(); });
ui['zoom-reset'].addEventListener('click', () => { zoom = 1; resizeCanvas(); });
new ResizeObserver(resizeCanvas).observe(ui.viewport);

async function start() {
  ({ state, project, requestKey } = await request('/api/workspace'));
  ui['project-subtitle'].textContent = project ? project.name + ' · ' + project.commit.slice(0, 9) : '제품 프레임 연결 대기';
  ui['frame-layout'].hidden = !project;
  ui['frame-empty'].hidden = Boolean(project);
  if (project) {
    focusFrame('기준 화면', '/frame');
    resizeCanvas();
  }
  showHistory();
  update();
  await showModels();
  notice(ready ? '정책 대화를 시작할 수 있습니다.' : '모델을 연결하면 정책 대화를 시작합니다.');
}
start().catch(error => notice(error.message, true));
