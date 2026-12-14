import { z } from 'zod';
import { digestSchema, localCanvas, localOrigin, project, projectIdSchema, readCliProof, screen,
  screenIdSchema, signDevelopmentCompletion } from './policy-review-client.mjs';

export const developmentRequestId = z.string().regex(/^dev-[a-f0-9]{32}$/);
export const developmentRequest = z.object({ id: developmentRequestId, sentAt: z.string(), digest: digestSchema,
  title: z.string(), screen, repository: z.string().nullable() });
const developmentInbox = z.object({ project, requests: z.array(developmentRequest) });
const developmentChange = z.object({
  action: z.enum(['add', 'edit', 'delete', 'restore']), description: z.string(), scope: z.array(z.string()),
  inspected: z.number().int().nonnegative(), reviewedAt: z.string(), instruction: z.string().optional(),
  policy: z.object({ id: z.string(), title: z.string(), digest: digestSchema }).optional(),
  elementEdit: z.object({ operation: z.enum(['apply', 'reset']), component: z.string(), label: z.string(),
    selector: z.string(), property: z.string(), before: z.unknown(), after: z.unknown() }).optional(),
  references: z.array(z.object({ path: z.string(), sha256: digestSchema })).optional(),
  findings: z.array(z.object({ id: z.string(), title: z.string(), state: z.string(), kind: z.enum(['conflict', 'review']),
    reason: z.string(), digest: digestSchema, sourcePath: z.string().optional(), scenario: z.string().optional(),
    screenId: screenIdSchema.optional() })),
});
const completion = z.object({ commit: z.string(), files: z.array(z.string()), actor: z.string(), at: z.string() });
const evidence = z.object({ id: digestSchema, name: z.string(), mime: z.enum(['text/html', 'image/png', 'image/jpeg', 'image/webp']),
  size: z.number().int().positive() });
const briefScreen = screen.extend({ surface: z.string().optional(), device: z.string().optional(), notes: z.string().optional() });
const build = z.object({ commit: z.string(), artifact: z.string() });
const batch = z.object({
  scope: z.array(z.object({ screen: briefScreen, build })),
  tasks: z.array(z.object({ frameId: screenIdSchema, instruction: z.string(), contribution: z.string().optional() })),
  story: z.object({ actor: z.string(), goal: z.string(), value: z.string() }).optional(),
});
export const developmentDetail = z.object({ request: developmentRequest.extend({
  status: z.enum(['sent', 'queued', 'awaiting', 'approved', 'declined', 'completed']).optional(),
  completion: completion.optional(), evidence: z.array(evidence).optional(),
}), brief: z.object({
  formatVersion: z.literal(1), project, screen: briefScreen, build, title: z.string(), gherkin: z.string(), digest: digestSchema,
  sourceSha256: digestSchema, approvedAt: z.string().optional(), change: developmentChange.optional(), batch: batch.optional(),
  repository: z.string().nullable(), prototype: z.record(z.string(), z.unknown()),
}) });
export const verificationTargetsSchema = z.array(z.object({ policyFile: z.string(), scenario: z.string(),
  checks: z.array(z.object({ path: z.string(), test: z.string() })).optional(), npmScript: z.string().optional() })).max(20);
const developmentVersion = developmentDetail.extend({ version: digestSchema.optional(), verificationTargets: verificationTargetsSchema.optional() });

export function developmentClient(configuredOrigin) {
  const origin = localOrigin(configuredOrigin);
  const request = localCanvas(origin, { serverErrors: true, timeoutMs: 12_000 });
  const api = (projectId, route) => '/p/' + projectIdSchema.parse(projectId) + '/api/' + route;
  const post = (body, signal, headers) => ({
    method: 'POST', signal, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
  const list = async (projectId, signal) => {
    const data = await request(api(projectId, 'development-requests'), developmentInbox, { signal });
    if (data.project.id !== projectId) throw new Error('개발 수신함의 프로젝트가 요청과 일치하지 않습니다.');
    return data;
  };

  async function read(projectId, requestId, signal) {
    const params = new URLSearchParams({ id: developmentRequestId.parse(requestId) });
    const data = await request(api(projectId, 'development-requests?' + params), developmentVersion, { signal });
    const { brief } = data;
    if (data.request.id !== requestId || brief.project.id !== projectId || data.request.digest !== brief.digest ||
        data.request.screen.id !== brief.screen.id || data.request.repository !== brief.repository) {
      throw new Error('개발지시서의 프로젝트 또는 요청 ID가 일치하지 않습니다.');
    }
    return data;
  }

  async function versionOf(projectId, requestId, signal) {
    const { version } = await read(projectId, requestId, signal);
    if (!version) throw new Error('개발 요청 버전을 찾지 못했습니다. 실행 중인 정책 캔버스를 업데이트해 주세요.');
    return version;
  }

  function links(projectId, requestId, evidence = []) {
    const root = '/p/' + projectIdSchema.parse(projectId);
    developmentRequestId.parse(requestId);
    return { inboxUrl: new URL(root + '/?' + new URLSearchParams({ inbox: requestId }), origin).href,
      files: evidence.map(file => ({ ...file,
        url: new URL(root + '/development-evidence?' + new URLSearchParams({ request: requestId, file: file.id }), origin).href })) };
  }

  async function attach(projectId, requestId, filePath, signal) {
    const version = await versionOf(projectId, requestId, signal);
    const session = await request(api(projectId, 'workspace'), z.object({
      activeProject: projectIdSchema, requestKey: z.string().min(1),
    }), { signal });
    if (session.activeProject !== projectId) throw new Error('개발 수신함의 프로젝트가 요청과 일치하지 않습니다.');
    const { evidence: files } = await request(api(projectId, 'development-evidence'), z.object({ evidence: z.array(evidence) }),
      post({ requestId, version, path: filePath }, signal, { Origin: origin, 'X-Policy-Session': session.requestKey }));
    return links(projectId, requestId, files);
  }

  async function complete(projectId, requestId, proofFile, signal) {
    const version = await versionOf(projectId, requestId, signal);
    const at = Date.now();
    const proof = signDevelopmentCompletion(readCliProof(proofFile), { origin, projectId, requestId, version, at });
    return request(api(projectId, 'cli-development-completion'), z.object({ completion }),
      post({ requestId, version, at, proof }, signal));
  }

  return { list, read, links, attach, complete };
}
