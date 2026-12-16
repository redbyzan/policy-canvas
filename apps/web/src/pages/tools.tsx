import { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PolicyContent, type ParsedPolicy } from '../canvas/policy-review/document.tsx';

type Issue = { number: number; url: string };
type Draft = { source: string; digest: string };
type Observation = {
  match?: boolean;
  observed?: {
    authenticated?: { httpStatus?: number };
    unauthenticated?: { httpStatus?: number };
    browserExecutorCalls?: number;
  };
};
type Operation = {
  id: string; title: string; protocol: string; operation: string; policyId: string;
  feature: string; expected: unknown;
  work: { draft?: Draft | null; approved: boolean; connected: boolean; verified: boolean; review?: Observation | null; issue?: Issue };
};
type Listing = { project: { name: string }; requestKey: string; revision: number; operations: Operation[] };
type Inspection = { digest: string; inspection: string };
type Handoff = { id: string; repository: string; issue?: Issue };
type Action = 'draft' | 'inspect' | 'approve' | 'verify' | 'handoff-preview' | 'handoff-submit';

async function json<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || '요청을 완료하지 못했습니다.');
  return data;
}

function post<T>(listing: Listing, path: string, body: object): Promise<T> {
  return json<T>('api/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Policy-Session': listing.requestKey },
    body: JSON.stringify(body),
  });
}

const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);
const targetName = (operation: Operation) => operation.protocol.toUpperCase() + ' ' + operation.operation;
const draftSource = (operation?: Operation) => operation?.work.draft?.source ?? operation?.feature ?? '';

function observationText(result?: Observation | null) {
  if (!result) return '';
  const observed = result.observed;
  const statuses = [['인증', observed?.authenticated], ['미인증', observed?.unauthenticated]] as const;
  return [
    result.match === false ? '기대 결과와 다릅니다.' : '기대 결과와 일치합니다.',
    ...statuses.flatMap(([label, response]) => typeof response?.httpStatus === 'number' ? [label + ' HTTP ' + response.httpStatus] : []),
    ...(Number.isInteger(observed?.browserExecutorCalls) ? ['브라우저 실행 ' + observed?.browserExecutorCalls + '회'] : []),
  ].join('  ·  ');
}

function ToolHeading({ project }: { project?: string }) {
  return <div className="project-heading">
    <div><p className="tools-context" id="tools-title">{project}</p><h1>도구·API 정책</h1></div>
  </div>;
}

function Tools({ initial }: { initial: Listing }) {
  const [listing, setListing] = useState(initial);
  const [selectedId, setSelectedId] = useState<string | undefined>(initial.operations[0]?.id);
  const [source, setSource] = useState(draftSource(initial.operations[0]));
  const [inspection, setInspection] = useState<Inspection>();
  const [document, setDocument] = useState<{ parsed: ParsedPolicy; source: string }>();
  const [result, setResult] = useState<Observation | null | undefined>(initial.operations[0]?.work.review);
  const [issue, setIssue] = useState(initial.operations[0]?.work.issue);
  const [handoff, setHandoff] = useState<Handoff>();
  const [status, setStatus] = useState<{ text: string; error?: boolean }>({ text: '' });
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const sourceField = useRef<HTMLTextAreaElement>(null);
  const selected = listing.operations.find(operation => operation.id === selectedId);
  const work = selected?.work;
  const changed = source !== draftSource(selected);

  function present(operation?: Operation) {
    setSelectedId(operation?.id);
    setSource(draftSource(operation));
    setInspection(undefined);
    setDocument(undefined);
    setResult(operation?.work.review);
    setIssue(operation?.work.issue);
    setHandoff(undefined);
    setStatus({ text: '' });
  }

  async function refresh(id: string) {
    const next = await json<Listing>('api/operations');
    setListing(next);
    present(next.operations.find(operation => operation.id === id) ?? next.operations[0]);
  }

  async function action(run: (operation: Operation) => Promise<void>) {
    if (pending.current || !selected) return;
    pending.current = true;
    setBusy(true);
    setStatus({ text: '' });
    try { await run(selected); }
    catch (error) { setStatus({ text: errorText(error), error: true }); }
    finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function call<T>(operation: Operation, verb: Action, body: Record<string, string> = {}) {
    return post<T>(listing, 'operation-' + verb, { operationId: operation.id, revision: listing.revision, ...body });
  }

  const save = () => action(async operation => {
    await call(operation, 'draft', { source });
    await refresh(operation.id);
    setStatus({ text: '초안을 저장했습니다. 승인할 정책 내용을 확인해 주세요.' });
  });
  const inspect = () => action(async operation => {
    const { approved, draft } = operation.work;
    if (!draft) return;
    const viewed = approved ? undefined : await call<{ source: string; inspection: string }>(operation, 'inspect', { digest: draft.digest });
    const viewedSource = viewed?.source ?? draft.source;
    const parsed = await post<{ document: ParsedPolicy }>(listing, 'policy-document', { source: viewedSource });
    setDocument({ parsed: parsed.document, source: viewedSource });
    if (viewed) setInspection({ digest: draft.digest, inspection: viewed.inspection });
    setStatus({ text: approved ? '' : '정책을 확인한 뒤 승인할 수 있습니다.' });
  });
  const approve = () => action(async operation => {
    if (!inspection) return;
    await call(operation, 'approve', inspection);
    await refresh(operation.id);
    setStatus({ text: '이 버전을 승인했습니다.' });
  });
  const verify = () => action(async operation => {
    setStatus({ text: '자동으로 동작을 확인하고 있습니다.' });
    try {
      const observation = await call<Observation>(operation, 'verify');
      await refresh(operation.id);
      setResult(observation);
      setStatus({ text: observation.match ? '실행 검수를 통과했습니다.' : '기대값과 실제값을 비교하세요.', error: !observation.match });
    } catch (error) {
      await refresh(operation.id);
      throw error;
    }
  });
  const preview = () => action(async operation => {
    const response = await call<Handoff>(operation, 'handoff-preview');
    if (response.issue) {
      setIssue(response.issue);
      setStatus({ text: '이 승인에 연결된 개발 요청이 있습니다.' });
      return;
    }
    setHandoff(response);
  });
  const submit = () => action(async operation => {
    if (!handoff) return;
    const response = await call<Issue>(operation, 'handoff-submit', { id: handoff.id });
    await refresh(operation.id);
    setIssue(response);
    setStatus({ text: '개발 요청을 등록했습니다.' });
  });

  return <>
    <ToolHeading project={listing.project.name} />
    <p className="tools-context" id="tools-empty" hidden={Boolean(selected)}>이 프로젝트에 등록된 도구·API가 없습니다.</p>
    <p className="tools-status" id="operation-status" role="status" data-tone={status.error ? 'error' : ''}>{status.text}</p>
    <div className="tools-layout">
      <ul className="tools-list" id="operation-list" aria-label="등록된 도구·API">
        {listing.operations.map(operation => <li key={operation.id}>
          <button type="button" aria-pressed={operation.id === selectedId} disabled={busy} onClick={() => {
            if (pending.current) return;
            present(operation);
            sourceField.current?.focus();
          }}>
            <span>{operation.title}</span><small>{targetName(operation)}</small>
          </button>
        </li>)}
      </ul>
      {selected && work && <article className="project-section tools-work" id="operation-work" aria-labelledby="operation-heading">
        <header className="project-heading">
          <div><h2 id="operation-heading">{selected.title}</h2><p className="tools-context" id="operation-target">{[targetName(selected), selected.policyId].join('  ·  ')}</p></div>
          <span className="tools-context" id="operation-stage">{work.verified ? '검수 통과' : work.approved ? '승인됨' : '승인 대기'}</span>
        </header>
        <section className="tools-step">
          <label htmlFor="operation-source">정책 원문 편집</label>
          <textarea className="tools-source" id="operation-source" rows={12} spellCheck={false} value={source} readOnly={busy} ref={sourceField}
            onChange={event => {
              setSource(event.currentTarget.value);
              setInspection(undefined);
              setHandoff(undefined);
              setDocument(undefined);
            }} />
          <div className="project-actions">
            <button type="button" className="primary" id="operation-save" disabled={busy || Boolean(work.draft && !changed)} onClick={() => void save()}>초안 저장</button>
            <button type="button" className="secondary" id="operation-inspect" disabled={busy || changed || !work.draft} onClick={() => void inspect()}>정책 내용 보기</button>
            <button type="button" className="primary" id="operation-approve" hidden={!inspection || changed || work.approved} disabled={busy} onClick={() => void approve()}>정책 승인</button>
          </div>
          <div id="operation-policy-document" className="policy-document-content" hidden={!document}>
            {document && <PolicyContent policy={document.parsed} source={document.source} />}
          </div>
        </section>
        <section className="tools-step" aria-labelledby="verify-heading">
          <h3 id="verify-heading">실행 검수</h3>
          <p className="tools-context" id="operation-binding" hidden={!work.approved || work.connected}>이 화면의 자동 검수를 먼저 설정해 주세요.</p>
          <div className="project-actions">
            <button type="button" className="primary" id="operation-verify" disabled={busy || changed || !work.approved || !work.connected} onClick={() => void verify()}>검수 실행</button>
          </div>
          <p className="tools-result" id="operation-result" role="status">{observationText(result)}</p>
          <div className="tools-comparison">
            <details><summary>기대 결과</summary><pre id="operation-expected">{JSON.stringify(selected.expected, null, 2)}</pre></details>
            <details id="operation-observation" hidden={result?.observed === undefined}><summary>실제 응답</summary><pre id="operation-observed">{JSON.stringify(result?.observed, null, 2)}</pre></details>
          </div>
        </section>
        <section className="tools-step" aria-labelledby="handoff-heading">
          <h3 id="handoff-heading">개발 요청</h3>
          <button type="button" className="secondary" id="operation-handoff" disabled={busy || changed || !work.verified} onClick={() => void preview()}>보낼 내용 확인</button>
          <div className="tools-handoff-preview" id="operation-preview" data-id={handoff?.id} hidden={!handoff}>
            <p>대상 저장소 <strong id="operation-preview-repo">{handoff?.repository}</strong></p>
            <p className="tools-context">GitHub에 승인된 정책과 검수 결과를 보냅니다.</p>
            <div className="project-actions">
              <button type="button" className="primary" id="operation-submit" disabled={busy} onClick={() => void submit()}>개발 요청 보내기</button>
              <button type="button" className="secondary" id="operation-cancel" onClick={() => setHandoff(undefined)}>닫기</button>
            </div>
          </div>
          <a className="tools-issue" id="operation-issue" target="_blank" rel="noopener noreferrer" href={issue?.url} hidden={!issue}>
            {issue && 'GitHub 이슈 #' + issue.number + ' 열기'}
          </a>
        </section>
      </article>}
    </div>
  </>;
}

const slot = document.getElementById('tools-root');
if (slot) {
  const root = createRoot(slot);
  try {
    root.render(<Tools initial={await json<Listing>('api/operations')} />);
  } catch (error) {
    root.render(<><ToolHeading /><p className="tools-status" id="operation-status" role="status" data-tone="error">{errorText(error)}</p></>);
  }
}
