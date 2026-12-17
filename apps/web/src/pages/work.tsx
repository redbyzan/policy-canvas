import { useEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';

// Project work page: read-only projection of /api/project-work plus one explicit mutation (screen change send).
type Screen = { id: string; title: string };
type Output = { kind: string; title: string };
type ContinueEntry = {
  title: string; link: string; target: { kind: string; title: string };
  output?: Output | null; savedAt?: string | null; readOnly?: boolean;
};
type PolicyReview = { title: string; link: string; digest: string; draftTitle: string };
type DevelopmentReview = { title: string; link: string; kind: string; version?: string; digest?: string };
type RequestEntry = {
  title: string; link: string; status: string; kind: string; screens?: Screen[]; screen: Screen; updatedAt: string;
};
type GithubIssue = {
  repository: string; number: number; url: string; title: string; version: string; recordedAt?: string | null;
};
type RequestDetail = {
  id: string; kind: string; status: string; decision?: { value: string; at: string } | null;
  screens?: Screen[]; screen: Screen; digest?: string; version?: string; action?: string;
  change?: {
    policy?: { title: string; digest: string }; description: string; scope: string[];
    findings: { title: string; reason: string }[]; references?: { path: string; sha256: string }[];
  } | null;
  destination?: string; channel?: string; build: { commit?: string; artifact?: string };
  batch?: { tasks: { frameId: string; instruction: string }[]; scope: { screen: Screen }[] } | null;
  linkedPolicies?: number; completion?: { commit: string } | null; sentAt?: string | null; updatedAt: string;
  replacement?: { link: string } | null; implementation?: string; approval?: string;
  send?: Record<string, unknown> | null;
};
type ConversationDetail = {
  link: string; readOnly?: boolean; title: string; target: { deleted?: boolean };
  output?: Output | null;
  history: { role: string; text: string; attachments: { name?: string }[] }[];
};
type WorkData = {
  project: { name: string }; requestKey: string; revision: number;
  continue: ContinueEntry[];
  review: { policies: PolicyReview[]; development: DevelopmentReview[] };
  requests: RequestEntry[]; github: GithubIssue[]; githubIncomplete?: boolean;
  request?: RequestDetail | null; conversation?: ConversationDetail | null;
};
type Failure = { message: string; missing: boolean };
type Focus = 'target' | 'first' | 'retry' | null;
type ErrorBody = { error?: string; message?: string };

class HttpError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

const base = /^\/p\/[a-z0-9-]+(?=\/|$)/.exec(location.pathname)?.[0] ?? '';
const params = new URLSearchParams(location.search);
const statusLabels: Record<string, string> = { draft: '전송 전', sent: '수신함 접수', queued: '알림 전송', awaiting: '개발 승인 대기', approved: '개발 승인', completed: '개발 완료', declined: '개발 거절', previous: '이전 버전' };
const kindLabels: Record<string, string> = { policy: '정책 요청', 'screen-change': '화면 변경 요청' };
const outputLabels: Record<string, string> = { prototype: '프로토타입', screen: '화면', 'prototype-proposal': '프로토타입 제안', 'screen-proposal': '화면 제안', 'workflow-policy': '업무 흐름 정책', message: '마지막 답변' };
const targetLabels: Record<string, string> = { screen: '화면', project: '프로젝트', file: '참고 파일', archived: '이전 기록' };
const changeLabels: Record<string, string> = { add: '화면 추가', edit: '화면 변경', delete: '화면 삭제', restore: '화면 복구' };

const time = (value?: string | null) => value ? new Date(value).toLocaleString('ko-KR') : '-';
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);
const byId = (id: string) => document.getElementById(id);

async function readBody(response: Response): Promise<ErrorBody> {
  return await response.json().catch(() => ({})) as ErrorBody;
}

async function load(): Promise<WorkData> {
  const query = new URLSearchParams();
  for (const key of ['request', 'conversation']) {
    const value = params.get(key);
    if (value !== null) query.set(key, value);
  }
  const response = await fetch(base + '/api/project-work' + (query.size ? '?' + query : ''), { headers: { accept: 'application/json' } });
  const body = await readBody(response);
  if (!response.ok) throw new HttpError(body.error || body.message || '작업 목록을 불러오지 못했습니다.', response.status);
  return body as WorkData;
}

function focusTarget(data: WorkData | null, preferDetail = true) {
  const hash = location.hash.slice(1);
  const target = preferDetail && data?.request ? byId('detail-heading')
    : preferDetail && data?.conversation ? byId('history-heading')
    : ['continue', 'review', 'requests'].includes(hash) ? byId(hash + '-heading') : null;
  target?.focus({ preventScroll: false });
}

function Badge({ text }: { text: string }) { return <span className="work-badge">{text}</span>; }
function Empty({ text }: { text: string }) { return <p className="work-empty">{text}</p>; }
function Items<T>({ entries, render }: { entries: T[]; render: (entry: T) => ReactNode }) {
  return <ul className="work-list">{entries.map((entry, index) => <li className="work-item" key={index}>{render(entry)}</li>)}</ul>;
}

function Failed({ failure, retry }: { failure: Failure; retry: () => void }) {
  return <div className="work-error" role="alert">
    <span>{'불러오지 못했습니다. ' + failure.message}</span>
    <button type="button" onClick={retry}>다시 불러오기</button>
  </div>;
}

function Continue({ data }: { data: WorkData }) {
  if (!data.continue.length) return <Empty text="이어갈 저장된 대화가 없습니다." />;
  const renderEntry = (entry: ContinueEntry) => <>
    <a href={entry.link}>{entry.title}</a>
    <span className="work-meta"><Badge text={targetLabels[entry.target.kind] ?? '대상'} />{entry.target.title}</span>
    {entry.output && <span className="work-meta">{(outputLabels[entry.output.kind] ?? '결과') + ' · ' + entry.output.title}</span>}
    {entry.savedAt && <span className="work-meta">{'저장 ' + time(entry.savedAt)}</span>}
  </>;
  const live = data.continue.filter(entry => !entry.readOnly);
  const archived = data.continue.filter(entry => entry.readOnly);
  return <>
    {live.length > 0 && <Items entries={live} render={renderEntry} />}
    {archived.length > 0 && <><h3>이전 기록</h3><Items entries={archived} render={renderEntry} /></>}
  </>;
}

function Review({ data }: { data: WorkData }) {
  const { policies, development } = data.review;
  if (!policies.length && !development.length) return <Empty text="검토 대기 항목이 없습니다." />;
  return <>
    <h3>정책 검토 대기</h3>
    {policies.length ? <Items entries={policies} render={entry => <>
      <a href={entry.link}>{entry.title + ' · 초안 ' + entry.digest.slice(0, 8)}</a>
      <span className="work-meta">{entry.draftTitle}</span>
    </>} /> : <Empty text="정책 검토 대기 항목이 없습니다." />}
    <h3>개발 승인 대기</h3>
    {development.length ? <Items entries={development} render={entry => <>
      <a href={entry.link}>{entry.title}</a>
      <span className="work-meta">{entry.kind === 'screen-change' ? '전송 버전 ' + (entry.version ?? '').slice(0, 8) : '승인 버전 ' + (entry.digest ?? '').slice(0, 8)}</span>
    </>} /> : <Empty text="개발 승인 대기 항목이 없습니다." />}
  </>;
}

function IssueLink({ issue }: { issue: GithubIssue }) {
  const label = issue.repository + ' #' + issue.number;
  try {
    const url = new URL(issue.url);
    if (url.protocol === 'https:' && url.hostname === 'github.com' && !url.username && !url.password) {
      return <a href={url.href} target="_blank" rel="noopener noreferrer">{label}</a>;
    }
  } catch { /* Show the recorded result without an invalid link. */ }
  return <strong>{label}</strong>;
}

function Requests({ data }: { data: WorkData }) {
  if (!data.requests.length && !data.github.length && !data.githubIncomplete) return <Empty text="개발 요청이 없습니다." />;
  return <>
    <p><a href={base + '/?outbox=1'}>전송함 고급 작업 열기 (Codex 알림 · 직접 승인 · 완료 내용)</a></p>
    {data.requests.length > 0 && <Items entries={data.requests} render={entry => <>
      <a href={entry.link}>{entry.title}</a>
      <span className="work-meta"><Badge text={statusLabels[entry.status] ?? entry.status} />{kindLabels[entry.kind] + ' · ' + (entry.screens?.length ? entry.screens.length + '개 화면' : entry.screen.title)}</span>
      <span className="work-meta">{'마지막 처리 ' + time(entry.updatedAt)}</span>
    </>} />}
    {data.github.length > 0 && <><h3>GitHub 등록 결과</h3><Items entries={data.github} render={issue => <>
      <IssueLink issue={issue} />
      <strong>{issue.title}</strong>
      <span className="work-meta">{'전달 버전 ' + issue.version.slice(0, 12)}</span>
      {issue.recordedAt && <span className="work-meta">{'등록 ' + time(issue.recordedAt)}</span>}
    </>} /></>}
    {data.githubIncomplete && <p className="work-notice">일부 GitHub 전달 기록을 읽을 수 없습니다.</p>}
  </>;
}

function Detail({ data, detail, busy, sendRef, send }: {
  data: WorkData; detail: RequestDetail; busy: boolean;
  sendRef: { current: HTMLButtonElement | null }; send: (detail: RequestDetail) => void;
}) {
  const rows: [string, string | undefined][] = [
    ['요청 ID', detail.id],
    ['종류', kindLabels[detail.kind]],
    ['현재 상태', statusLabels[detail.status] ?? detail.status],
    ['기록된 결정', detail.decision ? (detail.decision.value === 'approved' ? '개발 승인' : '개발 거절') + ' · ' + time(detail.decision.at) : '아직 없음'],
    ['보낸 화면', (detail.screens ?? [detail.screen]).map(screen => screen.title + ' (' + screen.id + ')').join(', ')],
    [detail.kind === 'policy' ? '정책 승인 버전' : '화면 변경 버전', detail.digest ?? detail.version],
    ...(detail.action ? [['변경', changeLabels[detail.action]] as [string, string]] : []),
    ...(detail.change?.policy ? [['시안 연결 정책', detail.change.policy.title + ' · ' + detail.change.policy.digest.slice(0, 12)] as [string, string]] : []),
    ['전송 대상', data.project.name + ' 수신함'],
    ['대상 저장소', detail.destination ?? '저장소 미지정'],
    ['전송 채널', detail.channel === 'codex-inbox' ? 'Codex 에이전트 수신함' : '에이전트 수신함'],
    ['화면 기준', detail.build.commit || detail.build.artifact],
    ['포함 내용', detail.batch ? '공통 정책 한 건과 화면별 검증 기준'
      : detail.change ? '화면 변경 검토 범위' : '연결 정책 ' + detail.linkedPolicies + '개 · 전달용 수동 확인 미포함'],
    ...(detail.completion ? [['구현 커밋', detail.completion.commit] as [string, string]] : []),
    ['전송 시각', detail.sentAt ? time(detail.sentAt) : '전송 전'],
    ['마지막 처리', time(detail.updatedAt)],
  ];
  const tasks = new Map((detail.batch?.tasks ?? []).map(task => [task.frameId, task.instruction]));
  const { change } = detail;
  return <>
    <dl className="work-dl">
      {rows.filter(([, value]) => value !== undefined && value !== null && value !== '').map(([label, value]) =>
        <RowPair key={label} label={label} value={value} />)}
    </dl>
    {detail.batch && <>
      <h3>화면별 개발 범위</h3>
      <ul className="work-scope">{detail.batch.scope.map(({ screen }, index) => <li key={index}>{screen.title + ' · ' + tasks.get(screen.id)}</li>)}</ul>
    </>}
    {change && <>
      <h3>변경 범위</h3>
      <p>{change.description}</p>
      <ul className="work-scope">{change.scope.map((text, index) => <li key={index}>{text}</li>)}</ul>
      {change.findings.length > 0 && <ul className="work-scope">{change.findings.map((item, index) => <li key={index}>{item.title + ' · ' + item.reason}</li>)}</ul>}
      {change.references && change.references.length > 0 && <>
        <h3>참고 소스</h3>
        <ul className="work-scope">{change.references.map((item, index) => <li key={index}>{item.path + ' · ' + item.sha256.slice(0, 12)}</li>)}</ul>
      </>}
    </>}
    {detail.replacement && <p><a href={detail.replacement.link}>현재 요청 보기</a></p>}
    {detail.implementation && <p className="work-notice">{detail.implementation}</p>}
    {detail.approval && <p className="work-notice">{detail.approval}</p>}
    {detail.send && <>
      <h3>전달 요건</h3>
      <p>검토한 화면 변경 버전을 에이전트 수신함에 보냅니다. 접수 후 개발자는 별도로 개발 승인을 결정합니다.</p>
      <div className="work-actions">
        <button type="button" id="send-change" ref={sendRef} disabled={busy} onClick={() => send(detail)}>이 화면 변경 요청 보내기</button>
      </div>
    </>}
    <p><a href="work#requests">개발 요청 목록으로</a></p>
  </>;
}

function RowPair({ label, value }: { label: string; value: string | undefined }) {
  return <><dt>{label}</dt><dd>{value}</dd></>;
}

function History({ detail }: { detail: ConversationDetail }) {
  if (!detail.readOnly) return <p><a href={detail.link}>이 대화를 캔버스에서 이어하기</a></p>;
  const notice = detail.target.deleted ? '삭제된 화면의 대화 · 읽기 전용' : '화면 연결이 해제된 대화 · 읽기 전용';
  return <>
    <p className="work-notice">{notice}</p>
    <p className="work-meta">{detail.title + (detail.output ? ' · ' + (outputLabels[detail.output.kind] ?? '결과') + ': ' + detail.output.title : '')}</p>
    <div className="work-history">{detail.history.map((message, index) => <div className="work-message" key={index}>
      <strong>{message.role === 'user' ? '나 ' : '답변 '}</strong>{message.text}
      {message.attachments.filter(file => file.name).map((file, fileIndex) => <div className="work-meta" key={fileIndex}>{'첨부: ' + file.name}</div>)}
    </div>)}</div>
  </>;
}

function Work() {
  // `view.serial` changes per committed load so each result mounts fresh DOM, like the replaced vanilla page.
  const [view, setView] = useState<{ data: WorkData | null; failure: Failure | null; serial: number }>({ data: null, failure: null, serial: 0 });
  const [project, setProject] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const dataRef = useRef<WorkData | null>(null);
  const loadSequence = useRef(0);
  const sending = useRef(false);
  const focus = useRef<Focus>(null);
  const sendRef = useRef<HTMLButtonElement | null>(null);
  const refreshRef = useRef<(retry: boolean) => Promise<void>>(async () => {});

  refreshRef.current = async (retry: boolean) => {
    const sequence = ++loadSequence.current;
    setStatus('불러오는 중입니다.');
    try {
      const loaded = await load();
      if (sequence !== loadSequence.current) return;
      dataRef.current = loaded;
      focus.current = retry ? 'first' : 'target';
      setProject(loaded.project.name);
      setView(previous => ({ data: loaded, failure: null, serial: previous.serial + 1 }));
      setStatus('');
    } catch (error) {
      if (sequence !== loadSequence.current) return;
      const message = errorText(error);
      const missing = error instanceof HttpError && error.status === 404 && (params.has('request') || params.has('conversation'));
      dataRef.current = null;
      focus.current = !missing && retry ? 'retry' : null;
      setView(previous => ({ data: null, failure: { message, missing }, serial: previous.serial + 1 }));
      setStatus(missing ? message : '');
    }
  };
  const refresh = (retry: boolean) => refreshRef.current(retry);

  useEffect(() => {
    byId('canvas-link')?.setAttribute('href', base + '/canvas');
    const onHash = () => focusTarget(dataRef.current, false);
    const onShow = (event: PageTransitionEvent) => { if (event.persisted) void refreshRef.current(false); };
    window.addEventListener('hashchange', onHash);
    window.addEventListener('pageshow', onShow);
    void refreshRef.current(false);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('pageshow', onShow);
    };
  }, []);

  useEffect(() => {
    if (project) document.title = '프로젝트 작업 · ' + project + ' | 정책 캔버스';
  }, [project]);

  useEffect(() => {
    const action = focus.current;
    focus.current = null;
    if (action === 'target') focusTarget(view.data);
    else if (action === 'first') document.querySelector<HTMLElement>('.work-section h2')?.focus();
    else if (action === 'retry') document.querySelector<HTMLElement>('[data-list="continue"] button')?.focus();
  }, [view]);

  async function sendChange(detail: RequestDetail) {
    const current = dataRef.current;
    if (sending.current || !current) return;
    sending.current = true;
    setBusy(true);
    setStatus('전송하는 중입니다.');
    try {
      const response = await fetch(base + '/api/screen-change-request-send', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-policy-session': current.requestKey },
        body: JSON.stringify({ ...detail.send, revision: current.revision }),
      });
      const body = await readBody(response);
      if (!response.ok) throw new Error(body.error || body.message || '전송하지 못했습니다.');
      setStatus('전송했습니다. 같은 요청 ID로 상태를 확인합니다.');
      await refresh(false);
      setBusy(false);
    } catch (error) {
      setStatus(errorText(error));
      flushSync(() => setBusy(false));
      sendRef.current?.focus();
    } finally { sending.current = false; }
  }

  const { data, failure, serial } = view;
  const failed = (name: string) => failure && <Failed key={name + serial} failure={failure} retry={() => void refresh(true)} />;
  return <>
    <div className="project-heading"><div><p className="tools-context" id="work-project">{project}</p><h1>프로젝트 작업</h1></div></div>
    <nav className="work-nav" aria-label="프로젝트 작업 탐색">
      <a href="#continue">이어하기</a>
      <a href="#review">검토 대기</a>
      <a href="#requests">개발 요청</a>
    </nav>
    <p className="work-status" id="work-status" role="status" aria-live="polite">{status}</p>
    <section className="work-section" id="request-detail" aria-labelledby="detail-heading" hidden={!data?.request}>
      <h2 id="detail-heading" tabIndex={-1}>개발 요청 상세</h2>
      <div id="detail-body">{data?.request && <Detail key={serial} data={data} detail={data.request} busy={busy} sendRef={sendRef} send={detail => void sendChange(detail)} />}</div>
    </section>
    <section className="work-section" id="conversation-detail" aria-labelledby="history-heading" hidden={!data?.conversation}>
      <h2 id="history-heading" tabIndex={-1}>저장된 대화 기록</h2>
      <div id="history-body">{data?.conversation && <History key={serial} detail={data.conversation} />}</div>
    </section>
    <section className="work-section" id="continue" aria-labelledby="continue-heading">
      <div className="work-section-heading"><h2 id="continue-heading" tabIndex={-1}>이어하기</h2><a href="conversations">모든 대화 보기</a></div>
      <div className="work-list-host" data-list="continue">{data ? <Continue key={serial} data={data} /> : failed('continue')}</div>
    </section>
    <section className="work-section" id="review" aria-labelledby="review-heading">
      <h2 id="review-heading" tabIndex={-1}>검토 대기</h2>
      <div className="work-list-host" data-list="review">{data ? <Review key={serial} data={data} /> : failed('review')}</div>
    </section>
    <section className="work-section" id="requests" aria-labelledby="requests-heading">
      <h2 id="requests-heading" tabIndex={-1}>개발 요청</h2>
      <div className="work-list-host" data-list="requests">{data ? <Requests key={serial} data={data} /> : failed('requests')}</div>
    </section>
  </>;
}

const slot = document.getElementById('work-main');
if (slot) createRoot(slot).render(<Work />);
