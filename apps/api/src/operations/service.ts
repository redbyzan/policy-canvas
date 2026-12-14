import { hash } from '../../../../lib/policy.mjs';
import { canonicalJson, leaksCredentials, observeMatches, operationVersion, operationView, parseOperationFeature,
  runOperationProbe, type OperationEntry } from '../../../../lib/operations.mjs';
import { handoffOperation, inspectHandoffRepository, publishHandoff, type HandoffInput } from '../github-handoff.js';
import { reject } from '../http.js';
import type { OperationWork } from '../workspace.js';

export const operationActions = ['draft', 'inspect', 'approve', 'verify', 'handoff-preview', 'handoff-submit'] as const;
export type OperationAction = typeof operationActions[number];

interface OperationContext {
  id: string;
  operations: OperationEntry[];
  stateDirectory: string;
  isCurrent(): boolean;
  repositoryForProject(): string | undefined;
  operationWork(key: string): OperationWork;
  storeOperation(key: string, work: OperationWork): void;
  inspection(key: string, digest: unknown, until: string): Buffer;
  inspected(body: Record<string, unknown>, key: string): boolean;
}

export function createOperationService(context: OperationContext) {
  const { id, operations, stateDirectory, isCurrent, repositoryForProject, operationWork, storeOperation,
    inspection, inspected } = context;

  function currentOperationIssue(work: OperationWork, repository: string | undefined, version: string | undefined) {
    return work.handoff?.repository === repository && work.handoff?.version === version ? work.handoff?.issue : undefined;
  }

  function operationHandoffPackage(entry: OperationEntry, work: OperationWork) {
    if (process.env.POLICY_CANVAS_LOCAL_HANDOFF !== '1') reject('프로젝트 로컬 모드에서 개발 요청을 보내 주세요.', 403);
    const version = work.draft && operationVersion(entry, work.draft.digest);
    if (!work.draft || !work.approved || work.approved.version !== version) {
      reject('도구·API 정책과 기대 결과를 먼저 승인해 주세요.', 409);
    }
    if (!work.review || work.review.version !== version || work.draft.source !== entry.feature) {
      reject('현재 원문과 기대 결과로 실행 검증을 다시 진행해 주세요.', 409);
    }
    const repository = repositoryForProject();
    if (!repository) reject('프로젝트 설정에서 비공개 GitHub 저장소를 연결해 주세요.', 409);
    const { source, digest } = work.draft;
    const observedJson = canonicalJson(work.review.observed);
    const contract = { formatVersion: 1, policyId: entry.policyId,
      target: { id: entry.id, protocol: entry.protocol, operation: entry.operation }, expected: entry.expected };
    if (leaksCredentials(source, observedJson, canonicalJson(contract.expected))) {
      reject('전달할 정책과 검증 기록에서 로컬 경로 또는 인증정보를 제거해 주세요.');
    }
    const files = {
      'policy.feature': source,
      'contract.json': JSON.stringify(contract, null, 2) + '\n',
      'review.json': JSON.stringify({ formatVersion: 1, policyId: entry.policyId, verifiedAt: work.review.at,
        revision: work.review.revision, observed: work.review.observed }, null, 2) + '\n',
    };
    const requestId = hash(JSON.stringify([id, repository.toLowerCase(), entry.policyId, version, work.review.revision, work.review.at]));
    const manifest = { formatVersion: 1, requestId, project: id, repository, policyId: entry.policyId,
      policyDigest: digest, approvalVersion: version, approvedAt: work.approved.at, verifiedAt: work.review.at, revision: work.review.revision,
      files: Object.fromEntries(Object.entries(files).map(([name, content]) => [name, hash(content)])) };
    const input: HandoffInput = {
      repository, id: requestId, title: entry.title,
      issueMarkdown: [
        '## 승인된 정책',
        source.trimEnd().split('\n').map(line => '    ' + line).join('\n'),
        '## 식별된 대상',
        '`' + entry.id + '` — 프로토콜 `' + entry.protocol + '`, 연산 `' + entry.operation + '`',
        '## 실행 명령',
        '개발자 체크아웃에서 `npm run --silent ' + entry.script + '` 를 실행해 확인합니다.',
        '## 실행 검증',
        '검증 리비전 `' + work.review.revision + '`에서 기대 계약과 실제 관찰이 서버에서 일치함을 확인했습니다.',
        '전달 파일은 이 커밋에 고정되어 있습니다.',
      ].join('\n\n'),
      files: { ...files, 'manifest.json': JSON.stringify(manifest, null, 2) + '\n' },
    };
    const issue = currentOperationIssue(work, repository, version);
    return { input, issue, version, preview: { id: requestId, repository, title: entry.title, policyId: entry.policyId, issue,
      gherkin: source, target: contract.target, expected: entry.expected, script: entry.script,
      review: { at: work.review.at, revision: work.review.revision }, files: Object.keys(input.files) } };
  }

  async function observeOperation(entry: OperationEntry, work: OperationWork) {
    const clearReview = () => {
      if (work.review) storeOperation(entry.id, { ...work, review: null });
    };
    try {
      if (work.draft?.source !== entry.feature) {
        reject('이 정책의 자동 검수를 먼저 설정해 주세요.', 409);
      }
      const probe = await runOperationProbe(entry);
      if (leaksCredentials(canonicalJson(probe.observed))) {
        reject('검수 결과에 로컬 경로나 인증정보가 포함되어 있습니다.', 409);
      }
      const match = observeMatches(probe.observed, entry.expected);
      if (!match) clearReview();
      return { ...probe, match };
    } catch (error) {
      clearReview();
      reject(error instanceof Error ? error.message : '자동 검수를 실행하지 못했습니다.', 409);
    }
  }

  function list() {
    const repository = repositoryForProject();
    return operations.map(entry => {
      const work = operationWork(entry.id);
      const version = work.draft && operationVersion(entry, work.draft.digest);
      const approved = Boolean(version && work.approved?.version === version);
      const connected = work.draft?.source === entry.feature;
      const review = approved && connected && work.review?.version === version ? work.review : null;
      const issue = approved ? currentOperationIssue(work, repository, version) : undefined;
      return { ...operationView(entry), work: { draft: work.draft, approved, connected, verified: Boolean(review), review, issue } };
    });
  }

  async function execute(action: OperationAction, body: Record<string, unknown>) {
    if (typeof body.operationId !== 'string') reject('도구/API 등록을 확인해 주세요.');
    const entry = operations.find(operation => operation.id === body.operationId);
    if (!entry) reject('등록된 도구/API를 찾지 못했습니다.', 404);
    const work = operationWork(entry.id);
    if (action === 'draft') {
      const source = body.source === undefined ? entry.feature : body.source;
      if (typeof source !== 'string' || !source.trim() || source.length > 20000) reject('정책 원문을 확인해 주세요.');
      try { parseOperationFeature(source); }
      catch { reject('정책을 읽을 수 없습니다. 시나리오 제목과 조건·만일·그러면을 확인해 주세요.'); }
      if (leaksCredentials(source)) reject('정책 원문에서 로컬 경로 또는 인증정보를 제거해 주세요.');
      const digest = hash(source);
      if (work.draft?.digest !== digest) {
        storeOperation(entry.id, { ...work, draft: { source, digest }, approved: null, review: null });
      }
    } else if (action === 'inspect') {
      if (!work.draft || body.digest !== work.draft.digest) {
        reject('도구·API 정책을 다시 열어 주세요.', 409);
      }
      const until = String(Date.now() + 30 * 60_000);
      const version = operationVersion(entry, work.draft.digest);
      return { source: work.draft.source,
        inspection: until + '.' + inspection('operation:' + entry.id + ':' + version, body.digest, until).toString('hex') };
    } else if (action === 'approve') {
      const version = work.draft && operationVersion(entry, work.draft.digest);
      if (!work.draft || !version || body.digest !== work.draft.digest ||
          !inspected(body, 'operation:' + entry.id + ':' + version)) {
        reject('이 버전의 정책과 기대 결과를 다시 열어 주세요.', 409);
      }
      if (work.approved?.version !== version) {
        storeOperation(entry.id, { ...work, review: null,
          approved: { digest: work.draft.digest, version, at: new Date().toISOString() } });
      }
    } else if (action === 'verify') {
      const version = work.draft && operationVersion(entry, work.draft.digest);
      if (!work.draft || !version || work.approved?.version !== version) {
        reject('도구·API 정책과 기대 결과를 먼저 승인해 주세요.', 409);
      }
      const probe = await observeOperation(entry, work);
      if (probe.match && (work.review?.version !== version || work.review.revision !== probe.revision)) {
        const { revision, observed } = probe;
        storeOperation(entry.id, { ...work, review: { version, at: new Date().toISOString(),
          revision, digest: work.draft.digest, observed } });
      }
      return probe;
    } else if (action === 'handoff-preview') {
      const { input, preview, issue } = operationHandoffPackage(entry, work);
      if (!issue) await handoffOperation(() => inspectHandoffRepository(input.repository));
      return preview;
    } else if (action === 'handoff-submit') {
      const { input, issue: previousIssue, version } = operationHandoffPackage(entry, work);
      const verify = () => {
        const target = repositoryForProject();
        if (!isCurrent() || target !== input.repository || body.id !== input.id) {
          reject('작업 내용 또는 대상 저장소가 바뀌었습니다. 개발 요청을 다시 확인해 주세요.', 409);
        }
      };
      verify();
      const latest = await observeOperation(entry, work);
      if (!latest.match || latest.revision !== work.review?.revision) {
        if (latest.match) storeOperation(entry.id, { ...work, review: null });
        reject('검수 결과 또는 화면 버전이 바뀌었습니다. 검수를 다시 실행해 주세요.', 409);
      }
      if (previousIssue) return previousIssue;
      const issue = await handoffOperation(() => publishHandoff(input, stateDirectory, verify));
      storeOperation(entry.id, { ...work,
        handoff: { version, repository: input.repository, issue } });
      return issue;
    }
  }

  return { list, execute };
}
