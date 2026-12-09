import { renderPolicyDocument } from './policy-document.js';

const $ = id => document.getElementById(id);
const source = $('operation-source');
let requestKey;
let revision;
let operations = [];
let selected;
let inspection;
let result;
let pending = false;

function setStatus(message, isError = false) {
  const status = $('operation-status');
  status.textContent = message;
  status.dataset.tone = isError ? 'error' : '';
}

async function json(url, options) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || '요청을 완료하지 못했습니다.');
  return data;
}

function post(path, body) {
  return json('api/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Policy-Session': requestKey },
    body: JSON.stringify(body),
  });
}

function call(path, body = {}) {
  return post('operation-' + path, { operationId: selected.id, revision, ...body });
}

async function refresh(target = selected?.id) {
  const listing = await json('api/operations');
  requestKey = listing.requestKey;
  revision = listing.revision;
  operations = listing.operations;
  selected = operations.find(item => item.id === target) ?? operations[0];
  $('tools-title').textContent = listing.project.name;
  renderList();
}

function renderList() {
  $('operation-list').replaceChildren(...operations.map(operation => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-pressed', String(operation.id === selected?.id));
    const name = document.createElement('span');
    name.textContent = operation.title;
    const method = document.createElement('small');
    method.textContent = operation.protocol.toUpperCase() + ' ' + operation.operation;
    button.append(name, method);
    button.addEventListener('click', () => {
      selected = operation;
      present();
      renderList();
      source.focus();
    });
    button.disabled = pending;
    item.append(button);
    return item;
  }));
}

function toggleActions() {
  const work = selected?.work;
  const changed = source.value !== (work?.draft?.source ?? selected?.feature);
  $('operation-save').disabled = pending || Boolean(work?.draft && !changed);
  $('operation-inspect').disabled = pending || changed || !work?.draft;
  $('operation-approve').hidden = !inspection || changed || work?.approved;
  $('operation-approve').disabled = pending;
  $('operation-verify').disabled = pending || changed || !work?.approved || !work.connected;
  $('operation-handoff').disabled = pending || changed || !work?.verified;
  $('operation-submit').disabled = pending;
  source.readOnly = pending;
}

function present() {
  inspection = null;
  result = selected?.work.review;
  $('tools-empty').hidden = Boolean(selected);
  $('operation-work').hidden = !selected;
  $('operation-preview').hidden = true;
  $('operation-policy-document').hidden = true;
  $('operation-issue').hidden = true;
  setStatus('');
  if (!selected) return;
  $('operation-heading').textContent = selected.title;
  $('operation-binding').hidden = !selected.work.approved || selected.work.connected;
  $('operation-target').textContent = [selected.protocol.toUpperCase() + ' ' + selected.operation, selected.policyId].join('  ·  ');
  $('operation-stage').textContent = selected.work.verified ? '검수 통과' : selected.work.approved ? '승인됨' : '승인 대기';
  source.value = selected.work.draft?.source ?? selected.feature;
  $('operation-expected').textContent = JSON.stringify(selected.expected, null, 2);
  showObservation();
  if (selected.work.issue) showIssue(selected.work.issue);
  toggleActions();
}

function showIssue(issue) {
  const link = $('operation-issue');
  link.href = issue.url;
  link.textContent = 'GitHub 이슈 #' + issue.number + ' 열기';
  link.hidden = false;
}

function showObservation() {
  $('operation-observation').hidden = !result || result.observed === undefined;
  $('operation-observed').textContent = result?.observed === undefined ? '' : JSON.stringify(result.observed, null, 2);
  if (!result) {
    $('operation-result').textContent = '';
    return;
  }
  const statuses = [['인증', result.observed?.authenticated], ['미인증', result.observed?.unauthenticated]]
    .filter(([, response]) => typeof response?.httpStatus === 'number')
    .map(([label, response]) => label + ' HTTP ' + response.httpStatus);
  $('operation-result').textContent = [result.match === false ? '기대 결과와 다릅니다.' : '기대 결과와 일치합니다.', ...statuses,
    ...(Number.isInteger(result.observed?.browserExecutorCalls) ? ['브라우저 실행 ' + result.observed.browserExecutorCalls + '회'] : [])].join('  ·  ');
}

function action(id, fn) {
  $(id).addEventListener('click', async () => {
    if (pending || !selected) return;
    pending = true;
    setStatus('');
    toggleActions();
    try { await fn(); }
    catch (error) { setStatus(error.message, true); }
    finally {
      pending = false;
      renderList();
      toggleActions();
    }
  });
}

source.addEventListener('input', () => {
  inspection = null;
  $('operation-preview').hidden = true;
  $('operation-policy-document').hidden = true;
  toggleActions();
});
action('operation-save', async () => {
  await call('draft', { source: source.value });
  await refresh();
  present();
  setStatus('초안을 저장했습니다. 승인할 정책 내용을 확인해 주세요.');
});
action('operation-inspect', async () => {
  const { approved, draft } = selected.work;
  const viewed = approved ? draft : await call('inspect', { digest: draft.digest });
  const result = await post('policy-document', { source: viewed.source });
  renderPolicyDocument($('operation-policy-document'), result.document, viewed.source);
  $('operation-policy-document').hidden = false;
  if (!approved) inspection = { ...viewed, digest: draft.digest };
  setStatus(approved ? '' : '정책을 확인한 뒤 승인할 수 있습니다.');
});
action('operation-approve', async () => {
  await call('approve', { digest: inspection.digest, inspection: inspection.inspection });
  await refresh();
  present();
  setStatus('이 버전을 승인했습니다.');
});
action('operation-verify', async () => {
  setStatus('자동으로 동작을 확인하고 있습니다.');
  try {
    const observation = await call('verify');
    await refresh();
    present();
    result = observation;
    showObservation();
    setStatus(observation.match ? '실행 검수를 통과했습니다.' : '기대값과 실제값을 비교하세요.', !observation.match);
  } catch (error) {
    await refresh();
    present();
    throw error;
  }
});
action('operation-handoff', async () => {
  const preview = await call('handoff-preview');
  if (preview.issue) {
    showIssue(preview.issue);
    setStatus('이 승인에 연결된 개발 요청이 있습니다.');
    return;
  }
  $('operation-preview').dataset.id = preview.id;
  $('operation-preview-repo').textContent = preview.repository;
  $('operation-preview').hidden = false;
});
$('operation-cancel').addEventListener('click', () => { $('operation-preview').hidden = true; });
action('operation-submit', async () => {
  const issue = await call('handoff-submit', { id: $('operation-preview').dataset.id });
  await refresh();
  present();
  showIssue(issue);
  setStatus('개발 요청을 등록했습니다.');
});

refresh().then(present).catch(error => setStatus(error.message, true));
