import { Fragment, useSyncExternalStore } from 'react';
import type { ImplementationEvidence, ProductTestEvidence } from '../../../../../lib/policy-implementation.mjs';
import type { Store } from '../view-store.ts';
import { noProductTest, policyEntries, productTestLabels, productTestNames, reconnectSuffix,
  type ProductTestReport } from './summary.ts';

export type ProductTestsViewState = {
  reports: readonly ProductTestReport[];
  running: boolean;
  projectId: string;
};
type Format = (value: string | undefined) => string;
type Props = { store: Store<ProductTestsViewState>; format: Format; onRun: (policyIndex: number, scenario: string) => void };

function Note({ children, result }: { children: string; result?: string }) {
  return <p className="screen-notes" data-result={result}>{children}</p>;
}

function ProductTest({ test, entry, policyIndex, running, projectId, format, onRun }: {
  test: ProductTestEvidence; entry: ImplementationEvidence; policyIndex: number; running: boolean; projectId: string;
  format: Format; onRun: Props['onRun'];
}) {
  const result = test.kind === 'cucumber' ? entry.cucumber?.result : null;
  const attempt = test.lastAttempt;
  return <section className="implementation-test">
    <h5>{productTestNames[test.kind]}</h5>
    {!entry.historical && <>
      <p className="screen-notes" data-result={test.status} title={test.version}>
        {[productTestLabels[test.status], test.version && '버전 ' + test.version.slice(0, 8),
          test.checkedAt && format(test.checkedAt)].filter(Boolean).join(' · ')}</p>
      {result && <Note>{`${result.cases}개 사례 · ${result.outcomes.PASSED ?? 0}개 단계 통과`}</Note>}
      {test.kind === 'cucumber' && entry.cucumber?.legacy &&
        <Note>이전 방식으로 실행한 기록입니다 · Cucumber 테스트를 다시 실행해 주세요</Note>}
      {test.unavailableReason && <Note>{'실행 불가 · ' + test.unavailableReason}</Note>}
      {attempt && <Note result="failed">{[productTestLabels.error, attempt.message,
        attempt.version && attempt.version !== test.version ? '실행 당시 버전 ' + attempt.version.slice(0, 8) : '',
        format(attempt.at)].filter(Boolean).join(' · ')}</Note>}
      {test.kind === 'node' && !test.unavailableReason &&
        <code className="implementation-cli">{'npm exec -- policy-canvas verify-implementation --project ' + projectId}</code>}
      {test.runnable && <button type="button" className="secondary" disabled={running}
        data-run-scenario={entry.scenario} data-policy-index={policyIndex}
        onClick={() => onRun(policyIndex, entry.scenario)}>Cucumber 테스트 실행</button>}
    </>}
    {test.previous.length > 0 && <details>
      <summary>{'이전 버전 · ' + test.previous.length + '건'}</summary>
      <ul className="implementation-checks">
        {test.previous.map((previous, index) => <li key={index} title={previous.version}>
          {['이전 버전', productTestLabels[previous.status], '테스트 ' + previous.version.slice(0, 8),
            '정책 ' + previous.policyDigest.slice(0, 8), format(previous.checkedAt)].join(' · ')}</li>)}
      </ul>
    </details>}
  </section>;
}

function Scenario({ entry, ...rest }: { entry: ImplementationEvidence; policyIndex: number; running: boolean; projectId: string;
  format: Format; onRun: Props['onRun'] }) {
  return <article className="implementation-scenario">
    <h4>{entry.scenario}</h4>
    {(entry.historical || !entry.productTests.length) &&
      <Note>{noProductTest + (entry.historical ? reconnectSuffix : '')}</Note>}
    {entry.productTests.map(test => <ProductTest key={test.kind} test={test} entry={entry} {...rest} />)}
    {entry.policyFile && <Note>{'정책 파일 · ' + entry.policyFile}</Note>}
    {entry.implementation.length > 0 && <details>
      <summary>구현 코드</summary>
      {entry.implementation.map((ref, index) => <Fragment key={index}>
        <details>
          <summary><code>{ref.path + ':' + ref.line}</code>{ref.description ? ' · ' + ref.description : ''}</summary>
          <pre tabIndex={0}><code>{ref.excerpt}</code></pre>
        </details>
        {ref.change && <details>
          <summary>{(ref.change.kind === 'added' ? '추가된 파일 · ' : '코드 변경분 · ') + ref.path}</summary>
          <pre tabIndex={0}>{ref.change.diff + (ref.change.truncated ? '\n… 나머지 변경은 저장소에서 확인할 수 있습니다.' : '')}</pre>
        </details>}
      </Fragment>)}
    </details>}
    {entry.checks.length > 0 && <ul className="implementation-checks" aria-label="연결된 테스트">
      {entry.checks.map((check, index) => <li key={index}>{check.path + ' · ' + check.test}</li>)}
    </ul>}
  </article>;
}

export function EvidenceView({ store, format, onRun }: Props) {
  const { reports, running, projectId } = useSyncExternalStore(store.subscribe, store.get);
  return <>{reports.map((report, policyIndex) => <section className="implementation-policy" key={policyIndex}>
    <h3>{report.title}</h3>
    {policyEntries(report).map((entry, index) => <Scenario key={entry.policyFile + '/' + entry.scenario + '/' + index} entry={entry} policyIndex={policyIndex}
      running={running} projectId={projectId} format={format} onRun={onRun} />)}
    {report.needsCompletion && !report.evidence.some(entry => !entry.historical && entry.productTests.length) &&
      <Note>제품 코드와 테스트를 연결하고 개발 완료를 기록해 주세요.</Note>}
  </section>)}</>;
}

export function TextView({ store }: { store: Store<{ text: string }> }) {
  return <>{useSyncExternalStore(store.subscribe, store.get).text}</>;
}
