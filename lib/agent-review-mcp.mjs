import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';
import { policyDocument } from './policy-document.mjs';
import { developmentClient, developmentDetail, developmentRequest, developmentRequestId, verificationTargetsSchema } from './development-request-client.mjs';
import { digestSchema, localCanvas, localOrigin, project, projectIdSchema, reviewResult, screen, screenIdSchema } from './policy-review-client.mjs';
import { captureScreenPreview } from './mcp-screen-preview.mjs';
import { developmentBriefText } from '../public/development-request-message.mjs';

const resourceUri = 'ui://policy-canvas/review.html';
const developmentApprovalUri = 'ui://policy-canvas/development-approval.html';
const cardScript = new URL('../apps/web/dist/mcp-review/card.js', import.meta.url);
const cardTemplate = new URL('./agent-review-card.html', import.meta.url);
const developmentApprovalTemplate = new URL('./development-approval-card.html', import.meta.url);
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const approvalTarget = { projectId: projectIdSchema, screenId: screenIdSchema, digest: digestSchema };
const developmentDecision = developmentDetail.extend({ version: digestSchema, verificationTargets: verificationTargetsSchema.optional(),
  approvalUrl: z.url().optional(),
  request: developmentRequest.extend({ status: z.enum(['sent', 'queued', 'awaiting', 'approved', 'declined', 'completed']) }) });
const workspaceSession = z.object({ activeProject: projectIdSchema, requestKey: z.string().min(1),
  state: z.object({ revision: z.number().int().nonnegative() }) });
const draftInspection = z.object({ source: z.string(), inspection: z.string() });
const screenPreview = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('html'), html: z.string(), width: z.number(), height: z.number() }),
  z.object({ kind: z.literal('image'), src: z.string().regex(/^data:image\/(?:png|webp|jpeg);base64,[a-z0-9+/=]+$/i), width: z.number(), height: z.number() }),
]).nullable();
const run = promisify(execFile);

async function openLocalBrowser(url, signal) {
  const [command, ...args] = process.platform === 'darwin' ? ['/usr/bin/open'] :
    process.platform === 'win32' ? ['rundll32.exe', 'url.dll,FileProtocolHandler'] : ['xdg-open'];
  await run(command, [...args, url], { timeout: 5000, signal });
}

// Read-only hints from the Canvas registry; they are not executed here and do not count as passing results.
function verificationText(targets) {
  if (!targets?.length) return [];
  return ['', '등록된 검증 연결 (참고용이며 실행 결과가 아닙니다)', ...targets.map(item => '• ' + [item.policyFile + '::' + item.scenario,
    ...(item.checks ?? []).map(check => check.path + ' · ' + check.test), item.npmScript && 'npm 스크립트 ' + item.npmScript]
    .filter(Boolean).join(' · '))];
}

function result(message, structuredContent) {
  return { content: [{ type: 'text', text: message }], structuredContent };
}

function reportError(action) {
  return async (args, extra) => {
    try { return await action(args, extra); }
    catch (error) { return { isError: true, content: [{ type: 'text', text: error.message }] }; }
  };
}

function approvalResult(target, current, confirmation) {
  const { digest } = target;
  const status = current.review?.digest === digest ? current.review.status : current.review ? 'changed' : 'missing';
  const approvalStatus = {
    ...target, status, approved: status === 'approved',
    approvedAt: status === 'approved' ? current.review.approvedAt : null,
    ...(status === 'declined' && { declinedAt: current.review.declinedAt }),
    currentDigest: current.review?.digest ?? null, reviewUrl: current.reviewUrl,
    ...(confirmation ? { confirmation } : {}),
  };
  const message = ['Approval for ' + digest + ': ' + status, confirmation, current.reviewUrl].filter(Boolean).join('\n');
  return result(message, approvalStatus);
}

function pendingApproval(target, current) {
  if (current.review?.digest !== target.digest || current.review.status !== 'pending') return approvalResult(target, current);
  const response = approvalResult(target, current,
    '이 대화에서 승인 확인을 받지 못했습니다. 사용자가 아래 Gherkin 버전을 채팅에서 명시적으로 승인하면 에이전트가 같은 지문과 authorization: "explicit-user-approval"로 다시 호출해 기록할 수 있습니다. 캔버스에서 정책을 열어 승인해 주세요.');
  response.content[0].text += '\n\n' + current.review.source;
  return response;
}

export async function runAgentReviewMcp({ origin: configuredOrigin, version, developmentKeyFile, cliProofFile }) {
  const origin = localOrigin(configuredOrigin);
  const request = localCanvas(origin);
  const development = developmentClient(origin);
  const server = new McpServer({ name: 'policy-canvas', version }, {
    instructions: 'Show the user the exact Gherkin and reviewUrl. After a direct user message explicitly approves that displayed version, call policy_canvas_approve with the reviewed digest and authorization: "explicit-user-approval". Use that value only for direct user approval of the displayed version. Otherwise use interactive MCP confirmation or have the user approve at reviewUrl. Only continue implementation after policy_canvas_review_status confirms approval for the exact reviewed digest.',
  });
  const script = readFile(cardScript, 'utf8');
  async function renderCard(template) {
    try {
      const [html, bundle] = await Promise.all([readFile(template, 'utf8'), script]);
      return html.replace('<!-- MCP card script -->', () => '<script>' + bundle.replace(/<\/script/gi, '<\\/script') + '</script>');
    } catch { return null; }
  }
  const [cardReady, developmentCard] = await Promise.all([renderCard(cardTemplate), renderCard(developmentApprovalTemplate)]);
  function reviewLink(projectId, screenId, digest) {
    const link = new URL('/p/' + projectId + '/', origin);
    link.searchParams.set('screen', screenId);
    link.searchParams.set('panel', 'policy');
    if (digest) link.searchParams.set('draft', digest);
    return link.href;
  }
  const readReview = async (projectId, screenId, signal) => {
    const snapshot = await request('/p/' + projectId + '/api/agent-review?screen=' + screenId, reviewResult, { signal });
    if (snapshot.project.id !== projectId || snapshot.screen.id !== screenId) {
      throw new Error('The review response does not match the requested project and screen.');
    }
    return { ...snapshot, reviewUrl: reviewLink(projectId, screenId, snapshot.review?.digest) };
  };
  const reviewCardData = data => ({ ...data, document: policyDocument(data.review?.source) });

  server.registerTool('policy_canvas_find_screens', {
    description: 'List Policy Canvas projects, or list the screen IDs in a specified project. This tool does not write to the canvas.',
    inputSchema: { projectId: projectIdSchema.optional() },
    annotations: readOnly,
  }, reportError(async ({ projectId }) => {
    if (!projectId) {
      const data = await request('/api/projects', z.object({ projects: z.array(project) }));
      return result(data.projects.map(item => item.id + ' · ' + item.name).join('\n') || 'No projects found.', data);
    }
    const data = await request('/p/' + projectId + '/api/agent-review', z.object({ project, screens: z.array(screen) }));
    if (data.project.id !== projectId) throw new Error('The response does not match the requested project.');
    return result(data.screens.map(item => item.id + ' · ' + item.title).join('\n') || 'No screens found in this project.', data);
  }));

  server.registerTool('policy_canvas_development_requests', {
    description: 'List development requests sent to this project inbox or open the exact brief by request ID. Check the target project, build, and approved policy or reviewed screen-change scope before implementing.',
    inputSchema: { projectId: projectIdSchema, requestId: developmentRequestId.optional() },
    annotations: readOnly,
  }, reportError(async ({ projectId, requestId }, { signal }) => {
    if (!requestId) {
      const data = await development.list(projectId, signal);
      return result(data.requests.map(item => [item.id, item.screen.title, item.title, item.sentAt].join(' · ')).join('\n') ||
        'No current development requests in this project inbox.', data);
    }
    const { version: _version, request: { status, ...entry }, ...detail } = await development.read(projectId, requestId, signal);
    const data = { ...detail, request: entry, ...(status && { approvalStatus: status }) };
    const { brief } = data;
    const { inboxUrl, files } = development.links(projectId, requestId, data.request.evidence);
    return result([brief.project.name + ' · ' + (brief.batch ? brief.title : brief.screen.title), brief.repository, requestId, brief.build.commit,
      brief.digest, status && '개발 승인 상태 ' + status, developmentBriefText(brief), ...verificationText(data.verificationTargets), '개발 수신함 ' + inboxUrl,
      ...files.map(file => '검수 자료 · ' + file.name + ' · ' + file.url)].filter(Boolean).join('\n'),
    files.length ? { ...data, request: { ...data.request, evidence: files } } : data);
  }));

  const receivedRequest = { projectId: projectIdSchema, requestId: developmentRequestId };
  server.registerTool('policy_canvas_attach_development_evidence', {
    description: 'Attach a local HTML report, PNG, JPEG, or WebP to a received development request. Use only an authorized evidence file inside the product checkout.',
    inputSchema: { ...receivedRequest, filePath: z.string().trim().min(1).max(4096) },
    annotations: { ...readOnly, readOnlyHint: false },
  }, reportError(async ({ projectId, requestId, filePath }, { signal }) => {
    const data = await development.attach(projectId, requestId, filePath, signal);
    return result(['검수 자료를 첨부했습니다.', data.inboxUrl,
      ...data.files.map(file => file.name + ' · ' + file.url)].join('\n'), data);
  }));

  server.registerTool('policy_canvas_complete_development_request', {
    description: 'Record completion for a received and approved (when approval is required) screen edit request. Run this from the product checkout after verifying the committed implementation and adding its Policy-Canvas-Request trailer.',
    inputSchema: receivedRequest,
    annotations: { ...readOnly, readOnlyHint: false },
  }, reportError(async ({ projectId, requestId }, { signal }) => {
    const data = await development.complete(projectId, requestId, cliProofFile, signal);
    return result('개발 완료를 기록했습니다. ' + data.completion.commit, data);
  }));

  async function recordDevelopmentDecision(projectId, requestId, signal, action, version, handoffToken, resumeCodex = false) {
    const key = await readFile(developmentKeyFile, 'utf8').catch(() => '');
    if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('개발 승인은 캔버스 전송함의 개발 승인 검토에서 요청해 주세요.');
    return request('/p/' + projectId + '/api/development-request-decision', developmentDecision, {
      method: 'POST', signal,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({ action, version, requestId, handoffToken, ...(resumeCodex && { resumeCodex }) }),
    });
  }

  const decisionTokens = new Map();
  if (developmentCard) {
    registerAppResource(server, developmentApprovalUri, developmentApprovalUri, { mimeType: RESOURCE_MIME_TYPE }, async () => ({
      contents: [{ uri: developmentApprovalUri, mimeType: RESOURCE_MIME_TYPE, text: developmentCard }],
    }));
    registerAppTool(server, 'policy_canvas_save_development_decision', {
      description: 'Record the decision selected on the Policy Canvas development approval card.',
      inputSchema: { token: digestSchema, decision: z.enum(['approved', 'declined']) },
      annotations: { ...readOnly, readOnlyHint: false },
      _meta: { ui: { resourceUri: developmentApprovalUri, visibility: ['app'] } },
    }, reportError(async ({ token, decision }, { signal }) => {
      const target = decisionTokens.get(token);
      if (!target || target.expiresAt <= Date.now()) throw new Error('승인 카드가 만료됐습니다. 개발지시서를 다시 열어 주세요.');
      const { request } = await recordDevelopmentDecision(target.projectId, target.requestId, signal, decision, target.version,
        target.handoffToken, decision === 'approved' && Boolean(target.handoffToken));
      decisionTokens.delete(token);
      return result(request.status === 'completed' ? '이미 개발 완료된 요청입니다.' :
        request.status === 'approved' ? '개발 승인을 기록했습니다.' : '반려를 기록했습니다.', { status: request.status });
    }));
  }

  const confirmDevelopmentTool = {
    description: 'Request a developer decision for a specific Policy Canvas development request. If a card is returned, wait for the developer to choose on the card. Proceed only when the request is approved.',
    inputSchema: { projectId: projectIdSchema, requestId: developmentRequestId,
      handoffToken: digestSchema.optional().describe('Use only the token supplied in this Codex conversation’s queued Canvas approval link.') },
    annotations: { ...readOnly, readOnlyHint: false },
    ...(developmentCard ? { _meta: {
      ui: { resourceUri: developmentApprovalUri },
      'openai/ui': { preferredModelDisplayMode: 'inline' },
    } } : {}),
  };
  const confirmDevelopment = reportError(async ({ projectId, requestId, handoffToken }, { signal, requestId: toolCallId }) => {
    const elicitation = server.server.getClientCapabilities()?.elicitation;
    const post = (action, version) => recordDevelopmentDecision(projectId, requestId, signal, action, version, handoffToken);
    const opened = await post('open');
    if (opened.request.id !== requestId || opened.brief.project.id !== projectId) throw new Error('개발지시서의 프로젝트를 확인해 주세요.');
    const finish = data => {
      const status = data.request.status;
      return status === 'approved'
        ? result(['개발자가 이 버전의 구현을 승인했습니다.', data.brief.title, developmentBriefText(data.brief), ...verificationText(data.verificationTargets)].join('\n'), { status, ...data })
        : result('개발 승인 상태: ' + status, { status, requestId });
    };
    if (['approved', 'declined', 'completed'].includes(opened.request.status)) return finish(opened);
    const { brief, version } = opened;
    if (elicitation && (elicitation.form || !elicitation.url)) {
      const confirmation = await server.server.elicitInput({
        mode: 'form',
        message: [brief.project.name + ' · ' + (brief.batch ? brief.title : brief.screen.title), '이 개발지시서의 구현을 승인하시겠습니까?',
          '저장소 ' + (brief.repository ?? '로컬 프로젝트'), '기준 커밋 ' + brief.build.commit,
          '지시서 ' + requestId, developmentBriefText(brief)].join('\n\n'),
        requestedSchema: { type: 'object', properties: { approve: { type: 'boolean', title: '이 지시서의 개발을 승인합니다' } }, required: ['approve'] },
      }, { relatedRequestId: toolCallId, signal }).catch(() => null);
      signal.throwIfAborted();
      if (confirmation?.action === 'accept' && typeof confirmation.content?.approve === 'boolean') {
        return finish(await post(confirmation.content.approve ? 'approved' : 'declined', version));
      }
    }
    // Codex can return decline without displaying a native form. Keep the request pending until an explicit decision.
    const approvalPrompt = developmentCard ? '개발 승인 카드에서 승인 또는 반려를 선택해 주세요.' : '개발 승인 대기 중입니다.';
    const pending = result([approvalPrompt, opened.approvalUrl && '사용자가 브라우저에서 승인 여부를 선택할 주소 ' + opened.approvalUrl].filter(Boolean).join('\n'),
      { status: 'awaiting', requestId, ...(opened.approvalUrl && { approvalUrl: opened.approvalUrl }) });
    if (!developmentCard) return pending;
    const now = Date.now();
    for (const [token, target] of decisionTokens) if (target.expiresAt <= now) decisionTokens.delete(token);
    const token = randomBytes(32).toString('hex');
    decisionTokens.set(token, { projectId, requestId, version, handoffToken, expiresAt: now + 30 * 60_000 });
    return { ...pending, _meta: { developmentApproval: { brief, requestId, token, scopeText: developmentBriefText(brief),
      scopeTitle: brief.change ? '검토한 화면 변경과 정책 영향' : brief.batch ? '화면별 개발 범위와 승인된 정책' : '승인된 정책 원문' } } };
  });
  if (developmentCard) registerAppTool(server, 'policy_canvas_confirm_development_request', confirmDevelopmentTool, confirmDevelopment);
  else server.registerTool('policy_canvas_confirm_development_request', confirmDevelopmentTool, confirmDevelopment);
  const reviewTool = {
    description: 'Show the selected screen and exact current Gherkin, with a link to the running Policy Canvas for the user to review and approve.',
    inputSchema: { projectId: projectIdSchema, screenId: screenIdSchema },
    annotations: readOnly,
    ...(cardReady ? { _meta: { ui: { resourceUri } } } : {}),
  };
  const showReview = reportError(async ({ projectId, screenId }) => {
    const data = await readReview(projectId, screenId);
    const current = data.review;
    const summary = current ? [current.status, current.digest, current.source].join('\n') : 'No draft for this screen.';
    return withPolicyDecisionCard(result([data.project.name + ' · ' + data.screen.title, data.reviewUrl, summary].join('\n'),
      reviewCardData(data)), data);
  });
  if (cardReady) {
    registerAppTool(server, 'policy_canvas_review', reviewTool, showReview);
    registerAppResource(server, resourceUri, resourceUri, { mimeType: RESOURCE_MIME_TYPE }, async () => ({
      contents: [{ uri: resourceUri, mimeType: RESOURCE_MIME_TYPE, text: cardReady,
        _meta: { ui: { csp: { resourceDomains: ['data:'] } } } }],
    }));
  } else {
    server.registerTool('policy_canvas_review', reviewTool, showReview);
  }

  server.registerTool('policy_canvas_review_status', {
    description: 'Check whether the exact Gherkin digest previously shown to the user is currently approved for this screen. A previous approval or a newer version never counts.',
    inputSchema: approvalTarget,
    annotations: readOnly,
  }, reportError(async (target) => {
    return approvalResult(target, await readReview(target.projectId, target.screenId));
  }));

  async function recordPolicyDecision(target, source, signal, decision = 'approved') {
    const { projectId, screenId, digest } = target;
    const checked = await readReview(projectId, screenId, signal);
    if (checked.review?.digest !== digest || checked.review.status !== 'pending') return approvalResult(target, checked);
    const prefix = '/p/' + projectId + '/api/';
    const session = await request(prefix + 'workspace', workspaceSession, { signal });
    if (session.activeProject !== projectId) throw new Error('The work session does not match the selected project.');
    const post = (endpoint, schema, fields) => request(prefix + endpoint, schema, {
      method: 'POST', signal,
      headers: { Origin: origin, 'X-Policy-Session': session.requestKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ frameId: screenId, digest, revision: session.state.revision, ...fields }),
    });
    const inspected = await post('inspect-draft', draftInspection);
    if (inspected.source !== source) throw new Error('The Gherkin source changed. Review the current draft before deciding.');
    signal.throwIfAborted();
    await post(decision === 'approved' ? 'approve' : 'decline', z.unknown(), { inspection: inspected.inspection });
    return approvalResult(target, await readReview(projectId, screenId, signal));
  }

  // One-time, in-memory tokens bind a card click to the exact reviewed digest; they never reach the model-facing text.
  const policyApprovalTokens = new Map();
  if (cardReady) {
    registerAppTool(server, 'policy_canvas_open_review', {
      description: 'Open the selected local Policy Canvas review in the default browser from a user click on the review card.',
      inputSchema: { ...approvalTarget, digest: digestSchema.optional() },
      annotations: { ...readOnly, readOnlyHint: false },
      _meta: { ui: { resourceUri, visibility: ['app'] } },
    }, reportError(async ({ projectId, screenId, digest }, { signal }) => {
      await readReview(projectId, screenId, signal);
      const url = reviewLink(projectId, screenId, digest);
      try {
        await openLocalBrowser(url, signal);
        return result('캔버스 열기를 요청했습니다.', { opened: true, reviewUrl: url });
      } catch {
        signal.throwIfAborted();
        return result('기본 브라우저를 열지 못했습니다.', { opened: false, reviewUrl: url });
      }
    }));
    registerAppTool(server, 'policy_canvas_screen_preview', {
      description: 'Load the registered screen preview for the Policy Canvas review card.',
      inputSchema: { projectId: projectIdSchema, screenId: screenIdSchema, artifact: digestSchema },
      annotations: readOnly,
      _meta: { ui: { resourceUri, visibility: ['app'] } },
    }, reportError(async ({ projectId, screenId, artifact }, { signal }) => {
      const query = new URLSearchParams({ screen: screenId, artifact });
      const screen = await request('/p/' + projectId + '/api/agent-screen-preview?' + query, screenPreview, { signal });
      const preview = await captureScreenPreview(screen, signal);
      return { ...result('Screen preview', { available: Boolean(preview) }), _meta: { screenPreview: preview } };
    }));
    registerAppTool(server, 'policy_canvas_save_policy_approval', {
      description: 'Record the approval or rejection explicitly selected on the Policy Canvas review card.',
      inputSchema: { token: digestSchema, decision: z.enum(['approved', 'declined']).default('approved') },
      annotations: { ...readOnly, readOnlyHint: false },
      _meta: { ui: { resourceUri, visibility: ['app'] } },
    }, reportError(async ({ token, decision }, { signal }) => {
      const entry = policyApprovalTokens.get(token);
      policyApprovalTokens.delete(token);
      if (!entry || entry.expiresAt <= Date.now()) throw new Error('승인 카드가 만료됐습니다. 승인 요청을 다시 열어 주세요.');
      return recordPolicyDecision(entry.target, entry.source, signal, decision);
    }));
  }

  function withPolicyDecisionCard(response, snapshot) {
    if (!cardReady || snapshot.review?.status !== 'pending') return response;
    const { digest, source } = snapshot.review;
    const target = { projectId: snapshot.project.id, screenId: snapshot.screen.id, digest };
    const now = Date.now();
    for (const [token, entry] of policyApprovalTokens) if (entry.expiresAt <= now) policyApprovalTokens.delete(token);
    const token = randomBytes(32).toString('hex');
    policyApprovalTokens.set(token, { target, source, expiresAt: now + 30 * 60_000 });
    return { ...response, _meta: { policyApproval: { token, digest } } };
  }

  function offerPolicyApproval(target, current) {
    const pending = pendingApproval(target, current);
    if (!cardReady || current.review?.digest !== target.digest || current.review.status !== 'pending') return pending;
    pending.content[0].text = pending.content[0].text.replace('이 대화에서 승인 확인을 받지 못했습니다. ', '이 대화에서 승인 확인을 받지 못했습니다. 검토 카드에서 직접 승인하거나 거절할 수 있습니다. ');
    return withPolicyDecisionCard({ ...pending, structuredContent: { ...pending.structuredContent, ...reviewCardData(current) } }, current);
  }

  const approveTool = {
    description: 'Record approval for the exact reviewed project, screen, and Gherkin digest. Set authorization to explicit-user-approval after the user explicitly approves that displayed version in chat. Omit it to request interactive MCP confirmation.',
    inputSchema: {
      ...approvalTarget,
      authorization: z.literal('explicit-user-approval').optional().describe(
        'The agent attests that a direct user message explicitly approved this exact displayed Gherkin digest.'),
    },
    annotations: { ...readOnly, readOnlyHint: false },
    ...(cardReady ? { _meta: { ui: { resourceUri }, 'openai/ui': { preferredModelDisplayMode: 'inline' } } } : {}),
  };
  const confirmPolicy = reportError(async ({ authorization, ...target }, { signal, requestId }) => {
    const { projectId, screenId, digest } = target;
    const current = await readReview(projectId, screenId, signal);
    if (current.review?.digest !== digest || current.review.status !== 'pending') return approvalResult(target, current);
    if (authorization === 'explicit-user-approval') return recordPolicyDecision(target, current.review.source, signal);
    if (!server.server.getClientCapabilities()?.elicitation?.form) return offerPolicyApproval(target, current);

    let confirmation;
    try {
      confirmation = await server.server.elicitInput({
        mode: 'form',
        message: [current.project.name + ' · ' + current.screen.title,
          '아래 정책을 확인하고 승인해 주세요.', '버전: ' + digest, current.review.source].join('\n\n'),
        requestedSchema: { type: 'object', properties: { approve: { type: 'boolean', title: '이 정책을 승인합니다' } }, required: ['approve'] },
      }, { relatedRequestId: requestId, signal });
    } catch {
      signal.throwIfAborted();
      return offerPolicyApproval(target, await readReview(projectId, screenId, signal));
    }
    signal.throwIfAborted();
    if (confirmation.action !== 'accept' || confirmation.content?.approve !== true) {
      return offerPolicyApproval(target, await readReview(projectId, screenId, signal));
    }
    return recordPolicyDecision(target, current.review.source, signal);
  });
  if (cardReady) registerAppTool(server, 'policy_canvas_approve', approveTool, confirmPolicy);
  else server.registerTool('policy_canvas_approve', approveTool, confirmPolicy);

  await server.connect(new StdioServerTransport());
}
