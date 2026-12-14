const byId = id => document.getElementById(id);
const id = /^\/p\/([a-z0-9-]{1,64})\/settings$/.exec(location.pathname)?.[1];
const settingsPath = '/api/projects/' + id + '/settings';
let saved;
let pending = false;

async function request(path, body) {
  const response = await fetch(path, body ? {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Policy-Session': saved.requestKey },
    body: JSON.stringify({ revision: saved.revision, ...body }),
  } : undefined);
  if (response.status === 401) throw new Error('이 브라우저에서 기기를 다시 연결해 주세요.');
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '요청을 완료하지 못했습니다.');
  return data;
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function link(label, href, className = 'project-link') {
  const anchor = element('a', label, className);
  anchor.href = href;
  return anchor;
}

const projectHome = id => '/p/' + id + '/';

function renderList() {
  byId('project-list').replaceChildren(...saved.projects.map(project => {
    const card = element('li', '', 'project-card');
    const home = projectHome(project.id);
    const actions = element('div', '', 'project-actions');
    actions.append(link('캔버스 열기', home), link('도구·API', home + 'tools', 'project-link secondary'),
      link('설정', home + 'settings', 'project-link secondary'));
    card.append(element('h2', project.name),
      element('p', project.build?.label ?? '연결된 화면 없음'),
      element('p', project.repository || '저장소 연결 대기'), actions);
    return card;
  }));
  byId('project-list-view').hidden = false;
}

function renderSettingValues() {
  const { build, design, repository } = saved.project;
  byId('current-build').replaceChildren(...(build ? [
    element('strong', build.label), element('span', '출처 ' + build.source), element('code', build.commit),
  ] : [element('p', '연결된 화면 없음')]));
  byId('current-design').replaceChildren(...(design ? [
    element('strong', design.label), element('span', '출처 ' + design.source), element('span', '버전 ' + design.version),
  ] : [element('p', '디자인 시스템 연결 대기')]));
  byId('current-repository').replaceChildren(repository ? link(repository, 'https://github.com/' + repository, '')
    : element('p', '저장소 연결 대기'));
  const approvals = saved.approvals ?? [];
  byId('approval-count').textContent = String(approvals.length);
  byId('approval-history').replaceChildren(...(approvals.length ? approvals.map(record => {
    const details = element('details');
    const date = new Date(record.at);
    const approvedAt = Number.isNaN(date.valueOf()) ? '' : ' · ' + date.toLocaleString('ko-KR');
    const audit = [record.channel === 'cli' ? 'CLI' : record.channel, record.actor].filter(Boolean).join(' · ');
    details.append(element('summary', record.title + ' · ' + record.frameId),
      element('p', (record.currentBuild ? '현재 화면 버전' : '이전 화면 버전') + ' · ' + record.commit + approvedAt + (audit ? ' · ' + audit : '')),
      element('code', record.digest),
      element('pre', record.source));
    return details;
  }) : [element('p', '저장된 승인 기록이 없습니다.')]));
}

function selectOptions(control, options, selected, describe) {
  control.replaceChildren(new Option(options.length ? '선택해 주세요' : '등록된 선택 항목 없음', ''),
    ...options.map(item => new Option(describe(item), item.id)));
  control.value = selected ?? '';
  control.disabled = options.length === 0;
  control.required = true;
  control.closest('form').querySelector('button').disabled = control.disabled;
}

function renderSettings() {
  const { project, builds, designs } = saved;
  document.title = project.name + ' 설정 · 정책 캔버스';
  byId('settings-heading').textContent = project.name;
  byId('open-project').href = projectHome(project.id);
  byId('open-tools').href = projectHome(project.id) + 'tools';
  selectOptions(byId('setting-build'), builds, project.build?.id, item => item.label + ' · ' + item.source);
  selectOptions(byId('setting-design'), designs, project.design?.id, item => item.label + ' · ' + item.version);
  byId('setting-repository').value = project.repository;
  renderSettingValues();
  byId('project-settings-view').hidden = false;
  if (location.hash === '#setting-build') {
    const control = byId('setting-build');
    byId('build-heading').scrollIntoView({ block: 'start' });
    if (!control.disabled) control.focus({ preventScroll: true });
  }
  if (location.hash === '#project-approvals') {
    const approvals = byId('project-approvals');
    approvals.open = true;
    approvals.scrollIntoView({ block: 'start' });
  }
}

function feedback(node, body, error = false) {
  node.hidden = !body;
  node.textContent = body;
  node.toggleAttribute('data-error', error);
}

const register = byId('register-project');
byId('new-project').addEventListener('click', () => {
  register.hidden = false;
  byId('project-name').focus();
});
byId('cancel-register').addEventListener('click', () => {
  register.hidden = true;
  byId('new-project').focus();
});
register.addEventListener('submit', async event => {
  event.preventDefault();
  if (pending) return;
  pending = true;
  const submit = register.querySelector('[type="submit"]');
  submit.disabled = true;
  try {
    const result = await request('/api/projects', { name: byId('project-name').value });
    location.assign(projectHome(result.project.id) + 'settings');
  } catch (error) {
    feedback(byId('register-error'), error.message, true);
    submit.disabled = false;
    pending = false;
  }
});

for (const form of document.querySelectorAll('[data-setting]')) {
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (pending) return;
    pending = true;
    const submit = form.querySelector('button');
    const message = form.querySelector('.setting-feedback');
    submit.disabled = true;
    try {
      saved = await request(settingsPath, { field: form.dataset.setting, value: form.elements.namedItem('value').value });
      renderSettingValues();
      feedback(message, '저장했습니다.');
    } catch (error) {
      feedback(message, error.message, true);
    } finally {
      submit.disabled = false;
      pending = false;
    }
  });
}

try {
  saved = await request(id ? settingsPath : '/api/projects');
  if (id) renderSettings();
  else renderList();
} catch (error) {
  feedback(byId('project-page-error'), error.message, true);
} finally {
  byId('loading-projects').hidden = true;
}
