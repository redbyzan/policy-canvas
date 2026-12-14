// Project work page: read-only projection of /api/project-work plus one explicit mutation (screen change send).
const base = (/^\/p\/[a-z0-9-]+(?=\/|$)/.exec(location.pathname)?.[0] ?? '');
const params = new URLSearchParams(location.search);
const $ = id => document.getElementById(id);
const statusLabels = { draft: '전송 전', sent: '수신함 접수', queued: '알림 전송', awaiting: '개발 승인 대기', approved: '개발 승인', completed: '개발 완료', declined: '개발 거절', previous: '이전 버전' };
const kindLabels = { policy: '정책 요청', 'screen-change': '화면 변경 요청' };
const outputLabels = { prototype: '프로토타입', screen: '화면', 'prototype-proposal': '프로토타입 제안', 'screen-proposal': '화면 제안', 'workflow-policy': '업무 흐름 정책', message: '마지막 답변' };
const targetLabels = { screen: '화면', project: '프로젝트', file: '참고 파일', archived: '이전 기록' };
const changeLabels = { add: '화면 추가', edit: '화면 변경', delete: '화면 삭제', restore: '화면 복구' };
let data = null;
let sending = false;
let loadSequence = 0;

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'text') node.textContent = value; else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.filter(Boolean));
  return node;
}
const link = (text, href) => el('a', { href, text });
const time = value => value ? new Date(value).toLocaleString('ko-KR') : '-';
const badge = text => el('span', { class: 'work-badge', text });
function row(list, label, value) {
  if (value === undefined || value === null || value === '') return;
  list.append(el('dt', { text: label }), el('dd', {}, typeof value === 'string' ? document.createTextNode(value) : value));
}
function setStatus(text) { $('work-status').textContent = text; }

async function load() {
  const query = new URLSearchParams();
  for (const key of ['request', 'conversation']) if (params.has(key)) query.set(key, params.get(key));
  const response = await fetch(base + '/api/project-work' + (query.size ? '?' + query : ''), { headers: { accept: 'application/json' } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(body.error || body.message || '작업 목록을 불러오지 못했습니다.'), { status: response.status });
  return body;
}

function listHost(name) { return document.querySelector('[data-list="' + name + '"]'); }
function renderEmpty(host, text) { host.replaceChildren(el('p', { class: 'work-empty', text })); }
function renderFailure(host, message, restoreFocus) {
  const retry = el('button', { type: 'button', text: '다시 불러오기' });
  retry.addEventListener('click', () => refresh(true));
  host.replaceChildren(el('div', { class: 'work-error', role: 'alert' }, el('span', { text: '불러오지 못했습니다. ' + message }), retry));
  if (restoreFocus) retry.focus();
}
function items(entries, render) { return el('ul', { class: 'work-list' }, ...entries.map(entry => el('li', { class: 'work-item' }, ...render(entry)))); }

function renderContinue() {
  const host = listHost('continue');
  if (!data.continue.length) return renderEmpty(host, '이어갈 저장된 대화가 없습니다.');
  const renderEntry = entry => [
    link(entry.title, entry.link),
    el('span', { class: 'work-meta' }, badge(targetLabels[entry.target.kind] ?? '대상'), entry.target.title),
    entry.output && el('span', { class: 'work-meta', text: (outputLabels[entry.output.kind] ?? '결과') + ' · ' + entry.output.title }),
    entry.savedAt && el('span', { class: 'work-meta', text: '저장 ' + time(entry.savedAt) }),
  ];
  const live = data.continue.filter(entry => !entry.readOnly);
  const archived = data.continue.filter(entry => entry.readOnly);
  const parts = [];
  if (live.length) parts.push(items(live, renderEntry));
  if (archived.length) parts.push(el('h3', { text: '이전 기록' }), items(archived, renderEntry));
  host.replaceChildren(...parts);
}
function renderReview() {
  const host = listHost('review');
  const { policies, development } = data.review;
  if (!policies.length && !development.length) return renderEmpty(host, '검토 대기 항목이 없습니다.');
  const parts = [];
  parts.push(el('h3', { text: '정책 검토 대기' }));
  parts.push(policies.length ? items(policies, entry => [
    el('a', { href: entry.link, text: entry.title + ' · 초안 ' + entry.digest.slice(0, 8) }),
    el('span', { class: 'work-meta', text: entry.draftTitle })]) : el('p', { class: 'work-empty', text: '정책 검토 대기 항목이 없습니다.' }));
  parts.push(el('h3', { text: '개발 승인 대기' }));
  parts.push(development.length ? items(development, entry => [
    el('a', { href: entry.link, text: entry.title }),
    el('span', { class: 'work-meta', text: entry.kind === 'screen-change' ? '전송 버전 ' + (entry.version ?? '').slice(0, 8) : '승인 버전 ' + (entry.digest ?? '').slice(0, 8) })])
    : el('p', { class: 'work-empty', text: '개발 승인 대기 항목이 없습니다.' }));
  host.replaceChildren(...parts);
}
function issueLink(issue) {
  const label = issue.repository + ' #' + issue.number;
  try {
    const url = new URL(issue.url);
    if (url.protocol === 'https:' && url.hostname === 'github.com' && !url.username && !url.password) {
      return el('a', { href: url.href, text: label, target: '_blank', rel: 'noopener noreferrer' });
    }
  } catch { /* Show the recorded result without an invalid link. */ }
  return el('strong', { text: label });
}

function renderRequests() {
  const host = listHost('requests');
  if (!data.requests.length && !data.github.length && !data.githubIncomplete) return renderEmpty(host, '개발 요청이 없습니다.');
  const parts = [el('p', {}, el('a', { href: base + '/?outbox=1', text: '전송함 고급 작업 열기 (Codex 알림 · 직접 승인 · 완료 내용)' }))];
  if (data.requests.length) parts.push(items(data.requests, entry => [
    link(entry.title, entry.link),
    el('span', { class: 'work-meta' }, badge(statusLabels[entry.status] ?? entry.status), kindLabels[entry.kind] + ' · ' + (entry.screens?.length ? entry.screens.length + '개 화면' : entry.screen.title)),
    el('span', { class: 'work-meta', text: '마지막 처리 ' + time(entry.updatedAt) }),
  ]));
  if (data.github.length) parts.push(el('h3', { text: 'GitHub 등록 결과' }), items(data.github, issue => [
    issueLink(issue),
    el('strong', { text: issue.title }),
    el('span', { class: 'work-meta', text: '전달 버전 ' + issue.version.slice(0, 12) }),
    issue.recordedAt && el('span', { class: 'work-meta', text: '등록 ' + time(issue.recordedAt) }),
  ]));
  if (data.githubIncomplete) parts.push(el('p', { class: 'work-notice', text: '일부 GitHub 전달 기록을 읽을 수 없습니다.' }));
  host.replaceChildren(...parts);
}

function renderDetail() {
  const section = $('request-detail');
  const detail = data.request;
  section.hidden = !detail;
  if (!detail) return;
  const body = $('detail-body');
  const list = el('dl', { class: 'work-dl' });
  row(list, '요청 ID', detail.id);
  row(list, '종류', kindLabels[detail.kind]);
  row(list, '현재 상태', statusLabels[detail.status] ?? detail.status);
  row(list, '기록된 결정', detail.decision ? (detail.decision.value === 'approved' ? '개발 승인' : '개발 거절') + ' · ' + time(detail.decision.at) : '아직 없음');
  row(list, '보낸 화면', (detail.screens ?? [detail.screen]).map(screen => screen.title + ' (' + screen.id + ')').join(', '));
  row(list, detail.kind === 'policy' ? '정책 승인 버전' : '화면 변경 버전', detail.digest ?? detail.version);
  if (detail.action) row(list, '변경', changeLabels[detail.action]);
  if (detail.change?.policy) row(list, '시안 연결 정책', detail.change.policy.title + ' · ' + detail.change.policy.digest.slice(0, 12));
  row(list, '전송 대상', data.project.name + ' 수신함');
  row(list, '대상 저장소', detail.destination ?? '저장소 미지정');
  row(list, '전송 채널', detail.channel === 'codex-inbox' ? 'Codex 에이전트 수신함' : '에이전트 수신함');
  row(list, '화면 기준', detail.build.commit || detail.build.artifact);
  row(list, '포함 내용', detail.batch ? '공통 정책 한 건과 화면별 검증 기준'
    : detail.change ? '화면 변경 검토 범위' : '연결 정책 ' + detail.linkedPolicies + '개 · 전달용 수동 확인 미포함');
  if (detail.completion) row(list, '구현 커밋', detail.completion.commit);
  row(list, '전송 시각', detail.sentAt ? time(detail.sentAt) : '전송 전');
  row(list, '마지막 처리', time(detail.updatedAt));
  const parts = [list];
  if (detail.batch) {
    const tasks = new Map(detail.batch.tasks.map(task => [task.frameId, task.instruction]));
    parts.push(el('h3', { text: '화면별 개발 범위' }), el('ul', { class: 'work-scope' },
      ...detail.batch.scope.map(({ screen }) => el('li', { text: screen.title + ' · ' + tasks.get(screen.id) }))));
  }
  if (detail.change) {
    parts.push(el('h3', { text: '변경 범위' }), el('p', { text: detail.change.description }));
    parts.push(el('ul', { class: 'work-scope' }, ...detail.change.scope.map(text => el('li', { text }))));
    if (detail.change.findings.length) parts.push(el('ul', { class: 'work-scope' }, ...detail.change.findings.map(item =>
      el('li', { text: item.title + ' · ' + item.reason }))));
    if (detail.change.references?.length) {
      parts.push(el('h3', { text: '참고 소스' }), el('ul', { class: 'work-scope' },
        ...detail.change.references.map(item => el('li', { text: item.path + ' · ' + item.sha256.slice(0, 12) }))));
    }
  }
  if (detail.replacement) parts.push(el('p', {}, link('현재 요청 보기', detail.replacement.link)));
  if (detail.implementation) parts.push(el('p', { class: 'work-notice', text: detail.implementation }));
  if (detail.approval) parts.push(el('p', { class: 'work-notice', text: detail.approval }));
  if (detail.send) {
    parts.push(el('h3', { text: '전달 요건' }),
      el('p', { text: '검토한 화면 변경 버전을 에이전트 수신함에 보냅니다. 접수 후 개발자는 별도로 개발 승인을 결정합니다.' }));
    const button = el('button', { type: 'button', id: 'send-change', text: '이 화면 변경 요청 보내기' });
    button.addEventListener('click', () => sendChange(detail, button));
    parts.push(el('div', { class: 'work-actions' }, button));
  }
  parts.push(el('p', {}, link('개발 요청 목록으로', 'work#requests')));
  body.replaceChildren(...parts);
}
async function sendChange(detail, button) {
  if (sending) return;
  sending = true;
  button.disabled = true;
  setStatus('전송하는 중입니다.');
  try {
    const response = await fetch(base + '/api/screen-change-request-send', { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-policy-session': data.requestKey },
      body: JSON.stringify({ ...detail.send, revision: data.revision }) });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || body.message || '전송하지 못했습니다.');
    setStatus('전송했습니다. 같은 요청 ID로 상태를 확인합니다.');
    await refresh(false);
    $('detail-heading').focus();
  } catch (error) {
    setStatus(error.message);
    button.disabled = false;
    button.focus();
  } finally { sending = false; }
}

function renderHistory() {
  const section = $('conversation-detail');
  const detail = data.conversation;
  section.hidden = !detail;
  if (!detail) return;
  const body = $('history-body');
  if (!detail.readOnly) {
    body.replaceChildren(el('p', {}, link('이 대화를 캔버스에서 이어하기', detail.link)));
    return;
  }
  const message = detail.target.deleted ? '삭제된 화면의 대화 · 읽기 전용' : '화면 연결이 해제된 대화 · 읽기 전용';
  body.replaceChildren(el('p', { class: 'work-notice', text: message }),
    el('p', { class: 'work-meta', text: detail.title + (detail.output ? ' · ' + (outputLabels[detail.output.kind] ?? '결과') + ': ' + detail.output.title : '') }),
    el('div', { class: 'work-history' }, ...detail.history.map(message => el('div', { class: 'work-message' },
      el('strong', { text: message.role === 'user' ? '나 ' : '답변 ' }), message.text,
      ...message.attachments.filter(file => file.name).map(file => el('div', { class: 'work-meta', text: '첨부: ' + file.name }))))));
}

function render() {
  $('work-project').textContent = data.project.name;
  document.title = '프로젝트 작업 · ' + data.project.name + ' | 정책 캔버스';
  renderContinue(); renderReview(); renderRequests(); renderDetail(); renderHistory();
}
function focusTarget(preferDetail = true) {
  const hash = location.hash.slice(1);
  const target = preferDetail && data?.request ? $('detail-heading') : preferDetail && data?.conversation ? $('history-heading') :
    ['continue', 'review', 'requests'].includes(hash) ? $(hash + '-heading') : null;
  if (target) target.focus({ preventScroll: false });
}
async function refresh(retry) {
  const sequence = ++loadSequence;
  setStatus('불러오는 중입니다.');
  try {
    const loaded = await load();
    if (sequence !== loadSequence) return;
    data = loaded;
    render();
    setStatus('');
    if (!retry) focusTarget(); else document.querySelector('.work-section h2')?.focus();
  } catch (error) {
    if (sequence !== loadSequence) return;
    setStatus('');
    data = null;
    $('request-detail').hidden = true;
    $('conversation-detail').hidden = true;
    const missing = error.status === 404 && (params.has('request') || params.has('conversation'));
    for (const name of ['continue', 'review', 'requests']) renderFailure(listHost(name), error.message, !missing && name === 'continue' && retry);
    if (missing) setStatus(error.message);
  }
}
$('canvas-link').setAttribute('href', base + '/');
window.addEventListener('hashchange', () => focusTarget(false));
window.addEventListener('pageshow', event => { if (event.persisted) void refresh(false); });
refresh(false);
