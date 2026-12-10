import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { contextLimits } from './policy-context.mjs';

export const contextServer = 'policy_canvas_context';
export const contextTools = ['policy_context_list', 'policy_context_read'];
export const contextPath = '/internal/context-mcp';
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const bodyLimit = 16_000;
const digest = value => createHash('sha256').update(value).digest();
const text = (value, isError = false) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }],
  ...(isError && { isError }) });

function reply(res, status, message) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...(status === 405 && { Allow: 'POST' }) });
  res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message }, id: null }));
}

async function readBody(req) {
  if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return;
  let size = 0;
  const chunks = [];
  for await (const part of req) {
    size += part.length;
    if (size > bodyLimit) return;
    chunks.push(part);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* Invalid JSON is rejected by the caller. */ }
}

function contextServerFor(grant, valid) {
  const inactive = () => text('이 조회 요청의 범위가 만료되었습니다.', true);
  const { scope } = grant;
  const server = new McpServer({ name: contextServer, version: '1.0.0' });
  server.registerTool(contextTools[0], {
    description: 'List the approved policies and registered implementation/test records available for this one Policy Canvas dialogue. Metadata only.',
    inputSchema: {}, annotations: readOnly,
  }, async () => valid() ? text(scope.index()) : inactive());
  const cardId = z.string().regex(/^[a-f0-9]{18}$/);
  server.registerTool(contextTools[1], {
    description: 'Read the needed indexed records once. Supply 1–6 listed ids together as ids. Stale records are reported per id.',
    inputSchema: { ids: z.array(cardId).min(1).max(contextLimits.reads).optional(), id: cardId.optional() },
    annotations: { ...readOnly, idempotentHint: false },
  }, async ({ ids, id }) => {
    if (!valid()) return inactive();
    if ((!ids && !id) || (ids && id)) return text('읽을 자료의 id 목록을 지정해 주세요.', true);
    if (grant.readUsed) return text('이 대화에서 근거 조회를 완료했습니다.', true);
    grant.readUsed = true;
    if (id) {
      const result = await scope.read(id, valid);
      return !valid() ? inactive() : 'error' in result ? text(result.error, true) : text(result);
    }
    const results = [];
    for (const entry of new Set(ids)) {
      const result = await scope.read(entry, valid);
      if (!valid()) return inactive();
      results.push({ ...result, id: entry });
    }
    return text(results);
  });
  return server;
}

// Per-project registry of short-lived grants. A grant is valid only while its dialogue request is active.
export function createContextMcp(origin, isCurrent) {
  const grants = new Set();
  return {
    open(prefix, scope, signal) {
      const token = randomBytes(32).toString('hex');
      const grant = { key: digest(token), scope, signal, readUsed: false };
      grants.add(grant);
      return {
        server: contextServer, tools: contextTools, url: origin + prefix + contextPath,
        headers: { Authorization: 'Bearer ' + token },
        close: () => grants.delete(grant),
      };
    },
    async handle(req, res) {
      const supplied = /^Bearer ([a-f0-9]{64})$/.exec(String(req.headers.authorization ?? ''))?.[1];
      const key = supplied && digest(supplied);
      const match = key && [...grants].find(grant => timingSafeEqual(grant.key, key));
      const valid = () => Boolean(match && grants.has(match) && !match.signal.aborted && isCurrent());
      if (!valid()) return reply(res, 401, 'Unauthorized');
      if (req.method !== 'POST') return reply(res, 405, 'Method not allowed');
      const body = await readBody(req);
      if (!valid()) return reply(res, 401, 'Unauthorized');
      if (!body || typeof body !== 'object' || Array.isArray(body)) return reply(res, 400, 'Invalid request');
      const server = contextServerFor(match, valid);
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.once('close', () => { void server.close().catch(() => {}); });
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    },
  };
}
