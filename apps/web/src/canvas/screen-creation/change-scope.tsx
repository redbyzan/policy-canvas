import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';

export type ChangeFinding = {
  kind: string;
  title: string;
  state?: string;
  scenario?: string;
  reason?: string;
  sourcePath?: string;
  screenId?: string;
};
export type ChangeScopeData = {
  inspected: number;
  scope: readonly string[];
  findings: readonly ChangeFinding[];
  references?: readonly { path: string }[];
};
/** Returns the policy-tab URL for a screen that exists on the canvas, otherwise undefined (no link rendered). */
export type PolicyHref = (screenId: string) => string | undefined;

export function ChangeScope({ change, policyHref }: { change: ChangeScopeData; policyHref: PolicyHref }) {
  const conflicts = change.findings.filter(item => item.kind === 'conflict').length;
  const count = change.findings.length - conflicts;
  return <>
    <p className="screen-change-summary">
      {'정책 ' + change.inspected + '개 검사' + (change.findings.length
        ? ' · 충돌 후보 ' + conflicts + '개 · 영향 확인 ' + count + '개'
        : ' · 일치하는 충돌 후보 없음')}
    </p>
    <h3>개발 작업 범위</h3>
    <ul className="screen-change-tasks">
      {change.scope.map((text, index) => <li key={index}>{text}</li>)}
    </ul>
    {change.references?.length ? <details>
      <summary>{'화면 등록 근거 파일 ' + change.references.length + '개'}</summary>
      <ul className="screen-change-tasks">
        {change.references.map(({ path }, index) => <li key={index}>{path}</li>)}
      </ul>
    </details> : null}
    {change.findings.length ? <ul className="screen-change-findings" aria-label="범위에 포함된 기존 정책">
      {change.findings.map((finding, index) => {
        const href = finding.screenId ? policyHref(finding.screenId) : undefined;
        return <li key={index}>
          <span className="screen-change-kind" data-kind={finding.kind}>
            {finding.kind === 'conflict' ? '충돌 후보' : '영향 확인'}
          </span>
          <strong>{finding.title}</strong>
          <p className="screen-notes">{[finding.state, finding.scenario, finding.reason].filter(Boolean).join(' · ')}</p>
          {finding.sourcePath ? <p className="screen-notes">{'정책 원문 · ' + finding.sourcePath}</p> : null}
          {href ? <a href={href} target="_blank" rel="noopener">정책 화면 열기</a> : null}
        </li>;
      })}
    </ul> : null}
  </>;
}

const roots = new WeakMap<HTMLElement, Root>();

export function renderChangeScope(container: HTMLElement, change: ChangeScopeData, policyHref: PolicyHref) {
  let root = roots.get(container);
  if (!root) roots.set(container, root = createRoot(container));
  const view = root;
  flushSync(() => view.render(<ChangeScope change={change} policyHref={policyHref} />));
}
