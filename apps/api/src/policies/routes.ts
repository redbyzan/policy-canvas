import type { Request, Response } from 'express';
import { json, reject, respond } from '../http.js';
import { isReviewFrameId } from '../../../../packages/contracts/review.mjs';
import { policyReadingView } from '../../../../lib/policy-document.mjs';
import { policyImplementationResponse, runPolicyCucumber } from '../../../../lib/policy-implementation.mjs';
import type { Draft } from '../../../../lib/policy.mjs';
import type { ScreenWork } from '../workspace.js';

type PolicySelection = { title: string; source: string };

// Narrow project dependencies, observed at request time because the project reloads its catalog and state.
interface PolicyRouteDependencies {
  projectId: string;
  screen(frameId: string): { id: string; policyIds: string[] } | undefined;
  policy(policyId: string): { title: string; markdown: string } | undefined;
  screenWork(frameId: string): ScreenWork;
  currentApproval(work: ScreenWork, frameId: string): boolean;
  developmentRequired(frameId: string): boolean;
  isCurrent(): boolean;
}

type PolicyRoute = '/api/policy-document' | '/api/policy-implementation' | '/api/policy-implementation/run';

export function isPolicyRoute(path: string): path is PolicyRoute {
  return path === '/api/policy-document' || path === '/api/policy-implementation' || path === '/api/policy-implementation/run';
}

export async function handlePolicyRoute(req: Request, res: Response, path: PolicyRoute, deps: PolicyRouteDependencies) {
  if (path === '/api/policy-document') {
    const sourceLimit = 512 * 1024 + 32; // Imported policy plus a Gherkin fence.
    const { source } = await json(req, sourceLimit * 6 + 64);
    if (typeof source !== 'string') reject('확인할 정책 내용을 선택해 주세요.', 400);
    return respond(res, 200, { document: Buffer.byteLength(source) <= sourceLimit ? policyReadingView(source) : null });
  }
  const { frameId, policyId, digest, scenario } = await json(req);
  const frame = isReviewFrameId(frameId) ? deps.screen(frameId) : undefined;
  if (!frame || typeof policyId !== 'string') reject('구현을 확인할 정책 화면을 선택해 주세요.', 400);
  const work = deps.screenWork(frame.id);
  let policy: PolicySelection | undefined;
  if (policyId === 'workspace:approved' || policyId === 'workspace:draft') {
    const selected: Draft | undefined = policyId === 'workspace:draft' || deps.currentApproval(work, frame.id)
      ? work.draft : work.active?.draft;
    if (selected && selected.digest === digest) policy = { title: selected.title, source: selected.source };
  } else if (frame.policyIds.includes(policyId) || work.links?.some(link => link.id === policyId)) {
    const linked = deps.policy(policyId);
    if (linked) policy = { title: linked.title, source: linked.markdown };
  }
  if (!policy) reject('정책 버전이 바뀌었습니다. 정책 탭을 다시 열어 주세요.', 409);
  const root = process.env.POLICY_CANVAS_IMPLEMENTATION_ROOT;
  const enabled = process.env.POLICY_CANVAS_CUCUMBER === '1';
  const developmentScreen = deps.developmentRequired(frame.id) ? frame.id : undefined;
  if (path === '/api/policy-implementation/run') {
    if (!enabled) reject('이 프로젝트에서 로컬 Cucumber 실행이 꺼져 있습니다.', 403);
    if (!deps.isCurrent()) reject('프로젝트 연결이 바뀌었습니다. 다시 열어 주세요.', 409);
    try {
      await runPolicyCucumber(root, deps.projectId, policy.source, scenario, developmentScreen);
    } catch (error) {
      reject(error instanceof Error ? error.message : '테스트를 실행하지 못했습니다.', 409);
    }
  }
  const previousSources = policyId === 'workspace:draft' || policyId === 'workspace:approved'
    ? [work.previous, work.active?.draft?.source, ...(work.approvalHistory ?? []).map(record => record.draft?.source)]
      .filter(item => typeof item === 'string' && item !== policy.source) : [];
  return respond(res, 200, { title: policy.title, needsCompletion: Boolean(developmentScreen),
    ...await policyImplementationResponse(root, deps.projectId, policy.source, enabled, developmentScreen, previousSources) });
}
