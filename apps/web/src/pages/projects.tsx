import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { readStartScreen, saveStartScreen } from '../../../api/src/browser/start-preference.js';

type Connection = { label: string; source: string };
type Build = Connection & { id: string | null; commit: string };
type Design = Connection & { id: string; version: string };
type Project = {
  id: string; name: string; repository: string; build: Build | null; design: Design | null;
};
type Approval = {
  frameId: string; title: string; at: string; actor?: string; channel?: string;
  currentBuild: boolean; commit: string; digest: string; source: string;
};
type Session = { revision: number; requestKey: string };
type ProjectList = Session & { projects: Project[] };
type Settings = Session & {
  project: Project;
  builds: (Connection & { id: string })[];
  designs: Design[];
  approvals: Approval[];
};
type SettingField = 'build' | 'design' | 'repository';
type Notice = { message: string; error?: boolean };

const projectHome = (id: string) => '/p/' + id + '/';
const message = (error: unknown) => error instanceof Error ? error.message : String(error);
const formValue = (form: HTMLFormElement, name: string) => String(new FormData(form).get(name) ?? '');

async function request<T>(path: string, change?: { session: Session; input: Record<string, string> }): Promise<T> {
  const response = await fetch(path, change ? {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Policy-Session': change.session.requestKey },
    body: JSON.stringify({ revision: change.session.revision, ...change.input }),
  } : undefined);
  if (response.status === 401) throw new Error('이 브라우저에서 기기를 다시 연결해 주세요.');
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '요청을 완료하지 못했습니다.');
  return data;
}

function Projects({ data }: { data: ProjectList }) {
  const [registering, setRegistering] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const name = useRef<HTMLInputElement>(null);
  const start = useRef<HTMLButtonElement>(null);
  const moveFocus = useRef(false);
  useLayoutEffect(() => {
    if (!moveFocus.current) return;
    (registering ? name.current : start.current)?.focus();
    moveFocus.current = false;
  }, [registering]);

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const name = formValue(event.currentTarget, 'name');
    pending.current = true;
    setSaving(true);
    try {
      const result = await request<Settings>('/api/projects', { session: data, input: { name } });
      location.assign(projectHome(result.project.id) + 'settings');
    } catch (error) {
      setError(message(error));
      setSaving(false);
      pending.current = false;
    }
  }

  function toggleRegistration(open: boolean) {
    if (open === registering) {
      (open ? name.current : start.current)?.focus();
      return;
    }
    moveFocus.current = true;
    setRegistering(open);
  }

  return <section id="project-list-view" aria-labelledby="projects-heading">
    <div className="project-heading">
      <h1 id="projects-heading">프로젝트</h1>
      <button type="button" className="primary" id="new-project" ref={start} onClick={() => toggleRegistration(true)}>새 프로젝트</button>
    </div>
    <form className="project-section register-form" id="register-project" hidden={!registering} onSubmit={register}>
      <h2>새 프로젝트 등록</h2>
      <label htmlFor="project-name">프로젝트 이름</label>
      <input id="project-name" name="name" required maxLength={80} autoComplete="off" ref={name} />
      <p className="project-error" id="register-error" role="alert" hidden={!error} data-error={error ? '' : undefined}>{error}</p>
      <div className="project-actions">
        <button type="button" className="secondary" id="cancel-register" onClick={() => toggleRegistration(false)}>취소</button>
        <button className="primary" type="submit" disabled={saving}>등록</button>
      </div>
    </form>
    <ul className="project-grid" id="project-list" aria-label="등록한 프로젝트">
      {data.projects.map(project => {
        const home = projectHome(project.id);
        return <li className="project-card" key={project.id}>
          <h2>{project.name}</h2>
          <p>{project.build?.label ?? '연결된 화면 없음'}</p>
          <p>{project.repository || '저장소 연결 대기'}</p>
          <div className="project-actions">
            <a className="project-link" href={home}>프로젝트 열기</a>
            <a className="project-link secondary" href={home + 'tools'}>도구·API</a>
            <a className="project-link secondary" href={home + 'settings'}>설정</a>
          </div>
        </li>;
      })}
    </ul>
  </section>;
}

function Approvals({ approvals }: { approvals: Approval[] }) {
  return <details className="project-section" id="project-approvals" open={location.hash === '#project-approvals' || undefined}>
    <summary>승인 기록 <span id="approval-count">{approvals.length}</span></summary>
    <div id="approval-history">
      {approvals.length ? approvals.map(record => {
        const date = new Date(record.at);
        const approvedAt = Number.isNaN(date.valueOf()) ? '' : ' · ' + date.toLocaleString('ko-KR');
        const audit = [record.channel === 'cli' ? 'CLI' : record.channel, record.actor].filter(Boolean).join(' · ');
        return <details key={record.digest + ':' + record.at}>
          <summary>{record.title + ' · ' + record.frameId}</summary>
          <p>{(record.currentBuild ? '현재 화면 버전' : '이전 화면 버전') + ' · ' + record.commit +
            approvedAt + (audit ? ' · ' + audit : '')}</p>
          <code>{record.digest}</code>
          <pre>{record.source}</pre>
        </details>;
      }) : <p>저장된 승인 기록이 없습니다.</p>}
    </div>
  </details>;
}

function SettingFeedback({ value }: { value?: Notice }) {
  return <p className="setting-feedback" role="status" aria-live="polite" hidden={!value?.message}
    data-error={value?.error ? '' : undefined}>{value?.message}</p>;
}

function StartScreenSetting() {
  const [preference, setPreference] = useState<string>(() => readStartScreen() ?? '');
  const [feedback, setFeedback] = useState<Notice>();

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(saveStartScreen(preference) ? { message: '시작 화면을 저장했습니다.' }
      : { message: '이 브라우저에 시작 화면을 저장하지 못했습니다.', error: true });
  }

  return <section className="project-section" aria-labelledby="start-screen-heading">
    <h2 id="start-screen-heading">기본 시작 화면</h2>
    <form onSubmit={save}>
      <label htmlFor="start-screen-setting">이 브라우저에서 프로젝트를 열 때 표시할 화면</label>
      <div className="setting-action">
        <select id="start-screen-setting" value={preference} onChange={event => {
          setPreference(event.target.value);
          setFeedback(undefined);
        }} required>
          <option value="" disabled>선택해 주세요</option>
          <option value="conversations">AI 대화 목록</option>
          <option value="canvas">캔버스</option>
        </select>
        <button className="primary" type="submit">시작 화면 저장</button>
      </div>
      <SettingFeedback value={feedback} />
    </form>
  </section>;
}

function ProjectSettings({ initial, path }: { initial: Settings; path: string }) {
  const [saved, setSaved] = useState(initial);
  const [saving, setSaving] = useState<SettingField>();
  const [feedback, setFeedback] = useState<Partial<Record<SettingField, Notice>>>({});
  const pending = useRef(false);
  const buildControl = useRef<HTMLSelectElement>(null);
  const { project, builds, designs, approvals = [] } = saved;
  const { build, design, repository } = project;
  const home = projectHome(project.id);

  useLayoutEffect(() => {
    document.title = initial.project.name + ' 설정 · 정책 캔버스';
    if (location.hash === '#setting-build') {
      document.getElementById('build-heading')?.scrollIntoView({ block: 'start' });
      if (buildControl.current && !buildControl.current.disabled) buildControl.current.focus({ preventScroll: true });
    }
    if (location.hash === '#project-approvals') {
      document.getElementById('project-approvals')?.scrollIntoView({ block: 'start' });
    }
  }, [initial.project.name]);

  async function save(field: SettingField, event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const value = formValue(event.currentTarget, 'value');
    pending.current = true;
    setSaving(field);
    try {
      setSaved(await request<Settings>(path, { session: saved, input: { field, value } }));
      setFeedback(previous => ({ ...previous, [field]: { message: '저장했습니다.' } }));
    } catch (error) {
      setFeedback(previous => ({ ...previous, [field]: { message: message(error), error: true } }));
    } finally {
      pending.current = false;
      setSaving(undefined);
    }
  }

  return <section id="project-settings-view" aria-labelledby="settings-heading">
    <div className="project-heading">
      <div><p className="eyebrow">프로젝트 설정</p><h1 id="settings-heading">{project.name}</h1></div>
      <a className="project-link secondary" id="open-project" href={home + 'canvas'}>캔버스 열기</a>
    </div>
    <StartScreenSetting />
    <section className="project-section" aria-labelledby="build-heading">
      <h2 id="build-heading">화면 버전</h2>
      <div className="connection-value" id="current-build">{build ? <>
        <strong>{build.label}</strong><span>{'출처 ' + build.source}</span><code>{build.commit}</code>
      </> : <p>연결된 화면 없음</p>}</div>
      <form data-setting="build" onSubmit={event => void save('build', event)}>
        <label htmlFor="setting-build">사용할 화면 버전</label>
        <div className="setting-action">
          <select id="setting-build" name="value" defaultValue={initial.project.build?.id ?? ''} required disabled={!builds.length} ref={buildControl}>
            <option value="">{builds.length ? '선택해 주세요' : '등록된 선택 항목 없음'}</option>
            {builds.map(item => <option key={item.id} value={item.id}>{item.label + ' · ' + item.source}</option>)}
          </select>
          <button className="primary" type="submit" disabled={!builds.length || saving === 'build'}>화면 버전 저장</button>
        </div>
        <SettingFeedback value={feedback.build} />
      </form>
    </section>
    <section className="project-section" aria-labelledby="design-heading">
      <h2 id="design-heading">디자인 시스템</h2>
      <div className="connection-value" id="current-design">{design ? <>
        <strong>{design.label}</strong><span>{'출처 ' + design.source}</span><span>{'버전 ' + design.version}</span>
      </> : <p>디자인 시스템 연결 대기</p>}</div>
      <form data-setting="design" onSubmit={event => void save('design', event)}>
        <label htmlFor="setting-design">변경할 디자인 시스템과 버전</label>
        <div className="setting-action">
          <select id="setting-design" name="value" defaultValue={initial.project.design?.id ?? ''} required disabled={!designs.length}>
            <option value="">{designs.length ? '선택해 주세요' : '등록된 선택 항목 없음'}</option>
            {designs.map(item => <option key={item.id} value={item.id}>{item.label + ' · ' + item.version}</option>)}
          </select>
          <button className="primary" type="submit" disabled={!designs.length || saving === 'design'}>디자인 시스템 저장</button>
        </div>
        <SettingFeedback value={feedback.design} />
      </form>
    </section>
    <section className="project-section" aria-labelledby="repository-heading">
      <h2 id="repository-heading">개발 요청 대상 저장소</h2>
      <div className="connection-value" id="current-repository">{repository ? <a href={'https://github.com/' + repository}>{repository}</a>
        : <p>저장소 연결 대기</p>}</div>
      <form data-setting="repository" onSubmit={event => void save('repository', event)}>
        <label htmlFor="setting-repository">GitHub 저장소</label>
        <div className="setting-action">
          <input id="setting-repository" name="value" defaultValue={initial.project.repository} maxLength={140}
            placeholder="소유자명/저장소명" autoComplete="off" required />
          <button className="primary" type="submit" disabled={saving === 'repository'}>저장소 저장</button>
        </div>
        <SettingFeedback value={feedback.repository} />
      </form>
    </section>
    <section className="project-section" aria-labelledby="tools-heading">
      <h2 id="tools-heading">도구·API</h2>
      <div className="project-actions"><a className="project-link secondary" id="open-tools" href={home + 'tools'}>도구·API 정책 보기</a></div>
    </section>
    <Approvals approvals={approvals} />
  </section>;
}

const slot = document.getElementById('projects-root');
if (slot) {
  const root = createRoot(slot);
  const id = /^\/p\/([a-z0-9-]{1,64})\/settings$/.exec(location.pathname)?.[1];
  try {
    if (id) {
      const path = '/api/projects/' + id + '/settings';
      root.render(<ProjectSettings initial={await request<Settings>(path)} path={path} />);
    } else {
      root.render(<Projects data={await request<ProjectList>('/api/projects')} />);
    }
  } catch (error) {
    root.render(<p id="project-page-error" className="project-error" role="alert" data-error="">{message(error)}</p>);
  }
}
