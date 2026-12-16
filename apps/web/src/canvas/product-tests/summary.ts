import type { ImplementationEvidence, ProductTestEvidence } from '../../../../../lib/policy-implementation.mjs';

export type ProductTestReport = {
  title: string;
  evidence: ImplementationEvidence[];
  scenarios?: string[];
  needsReconnection?: boolean;
  needsCompletion?: boolean;
};
type Status = 'passed' | 'failed' | 'unverified' | 'unavailable' | 'error';

export const productTestNames = { node: 'Node.js 연결 검증', cucumber: 'Cucumber' } as const;
export const noProductTest = '제품 테스트 미연결';
export const reconnectSuffix = ' · 정책 변경 후 재연결 필요';
export const productTestLabels: Record<Status, string> = {
  passed: '제품 테스트 통과', failed: '제품 테스트 실패', unverified: '제품 테스트 미실행',
  unavailable: '제품 테스트 실행 불가', error: '제품 테스트 실행 오류',
};

export function missingProductTests({ evidence, scenarios = [] }: Pick<ProductTestReport, 'evidence' | 'scenarios'>): string[] {
  const connected = new Set(evidence.filter(entry => !entry.historical && entry.productTests.length).map(entry => entry.scenario));
  return scenarios.filter(name => !connected.has(name));
}

export function productTestSummary(reports: readonly ProductTestReport[]): string {
  const registered: ProductTestEvidence[] = reports.flatMap(report =>
    report.evidence.filter(entry => !entry.historical).flatMap(entry => entry.productTests));
  const reconnect = reports.some(report => report.needsReconnection);
  if (!registered.length) return noProductTest + (reconnect ? reconnectSuffix : '');
  const missing = reports.flatMap(missingProductTests).length;
  if (!missing && !reconnect && registered.every(test => test.status === 'passed' && !test.lastAttempt)) return productTestLabels.passed;
  const statuses = new Set<Status>(registered.flatMap((test): Status[] => [
    test.unavailableReason && test.status === 'unverified' ? 'unavailable' : test.status,
    ...(test.lastAttempt ? ['error' as const] : []),
  ]));
  statuses.delete('passed');
  const parts = (Object.keys(productTestLabels) as Status[]).filter(status => statuses.has(status)).map(status => productTestLabels[status]);
  if (missing || reconnect) parts.push(noProductTest + (reconnect ? reconnectSuffix : ''));
  return parts.join(' · ');
}

/** Policy sections to render: registered evidence plus placeholders for scenarios with no connected product test. */
export function policyEntries(report: ProductTestReport): ImplementationEvidence[] {
  const placeholders = missingProductTests(report)
    .filter(name => !report.evidence.some(entry => entry.scenario === name))
    .map((scenario): ImplementationEvidence => ({ scenario, policyFile: '', productTests: [], implementation: [], checks: [],
      status: 'unverified', cucumber: null }));
  return [...report.evidence, ...placeholders];
}
