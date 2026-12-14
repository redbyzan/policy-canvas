import type { Request, Response } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { json, reject, respond } from '../http.js';
import type { AgentDevelopmentRequest } from '../workspace.js';

interface DevelopmentRouteAccess {
  project: { id: string; name: string };
  developmentKey?: string;
  isCurrent: () => boolean;
  repository: () => string | null;
  requests: () => AgentDevelopmentRequest[];
  history: () => AgentDevelopmentRequest[];
  available: (request: AgentDevelopmentRequest, repository: string | null) => boolean;
  update: (request: AgentDevelopmentRequest,
    fields: Pick<AgentDevelopmentRequest, 'openedAt' | 'decision'>) => AgentDevelopmentRequest;
}

export function developmentRequestSummary({ id, sentAt, brief }: AgentDevelopmentRequest) {
  const { digest, title, screen, repository } = brief;
  return { id, sentAt, digest, title, screen: { id: screen.id, title: screen.title }, repository };
}
export function outboxEntry(request: AgentDevelopmentRequest, current: boolean) {
  const status = request.decision?.value ?? (!current ? 'stale' : request.pending ? 'draft' :
    request.openedAt ? 'awaiting' : request.queuedAt ? 'queued' : 'sent');
  return { ...developmentRequestSummary(request), status, current,
    ...(request.brief.change && { change: request.brief.change, version: request.version }), updatedAt: request.decision?.at ??
    request.openedAt ?? request.queuedAt ?? request.sentAt };
}

export function developmentRoute(method: string, path: string) {
  if (method === 'GET' && path === '/api/development-outbox') return 'outbox';
  if (method === 'GET' && path === '/api/development-requests') return 'inbox';
  if (method === 'POST' && path === '/api/development-request-decision') return 'decision';
}

type DevelopmentRoute = NonNullable<ReturnType<typeof developmentRoute>>;

export async function handleDevelopmentRoute(route: DevelopmentRoute, req: Request, res: Response, url: URL, access: DevelopmentRouteAccess) {
  const { project, developmentKey, isCurrent, repository: repositoryOf, requests: activeOf, history: historyOf,
    available, update } = access;
  if (route === 'outbox') {
    const repository = repositoryOf();
    const active = activeOf().map(request => outboxEntry(request, available(request, repository)));
    const history = historyOf().map(request => outboxEntry(request, false));
    return respond(res, 200, { requests: [...active, ...history].sort((a, b) => b.sentAt.localeCompare(a.sentAt)) });
  }
  if (route === 'decision') {
    const token = req.headers.authorization;
    if (!developmentKey || typeof token !== 'string' || !/^Bearer [a-f0-9]{64}$/.test(token) ||
        !timingSafeEqual(Buffer.from(token.slice(7), 'hex'), Buffer.from(developmentKey, 'hex'))) {
      reject('개발자 로컬 세션을 확인해 주세요.', 403);
    }
    const body = await json(req);
    const found = activeOf().find(request => request.id === body.requestId);
    const repository = repositoryOf();
    if (!isCurrent() || !found || found.pending || !available(found, repository)) {
      reject('현재 개발지시서를 다시 확인해 주세요.', 409);
    }
    const at = new Date().toISOString();
    let current = found;
    if (body.action === 'open') {
      if (!found.openedAt && !found.decision) current = update(found, { openedAt: at });
    } else {
      if (body.version !== found.version || !found.openedAt || (body.action !== 'approved' && body.action !== 'declined')) {
        reject('확인한 개발지시서와 개발 승인 결정을 보내 주세요.', 409);
      }
      if (found.decision && found.decision.value !== body.action) reject('이미 개발 승인 여부가 기록되었습니다.', 409);
      if (!found.decision) current = update(found, { decision: { value: body.action, at } });
    }
    return respond(res, 200, { request: outboxEntry(current, available(current, repository)), version: current.version, brief: current.brief });
  }
  const requestId = url.searchParams.get('id');
  const repository = repositoryOf();
  const requests = activeOf();
  if (requestId === null) {
    return respond(res, 200, { project, requests: requests
      .filter(request => !request.pending && available(request, repository))
      .sort((left, right) => right.sentAt.localeCompare(left.sentAt)).map(developmentRequestSummary) });
  }
  if (!/^dev-[a-f0-9]{32}$/.test(requestId)) reject('개발지시서 ID를 확인해 주세요.', 400);
  const request = requests.find(delivery => delivery.id === requestId);
  if (!request || request.pending) reject('이 프로젝트의 수신함에서 개발지시서를 찾지 못했습니다.', 404);
  if (!available(request, repository)) {
    reject('승인 버전 또는 대상 저장소가 바뀌었습니다. 최신 개발지시서를 보내 주세요.', 409);
  }
  if (developmentKey && request.decision?.value !== 'approved') {
    reject('연결된 Codex 세션에서 이 지시서의 개발 승인을 먼저 확인해 주세요.', 409);
  }
  return respond(res, 200, { request: developmentRequestSummary(request), brief: request.brief });
}
