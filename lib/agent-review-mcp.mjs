import { readFile } from 'node:fs/promises';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';

const resourceUri = 'ui://policy-canvas/review.html';
const cardScript = new URL('../apps/web/dist/mcp-review/card.js', import.meta.url);
const cardTemplate = new URL('./agent-review-card.html', import.meta.url);
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const projectIdSchema = z.string().min(1).max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const screenIdSchema = z.string().regex(/^[a-z0-9-]{1,100}$/);
const digestSchema = z.string().regex(/^[a-f0-9]{64}$/);
const project = z.object({ id: projectIdSchema, name: z.string() });
const screen = z.object({ id: screenIdSchema, title: z.string() });
const approval = z.object({ digest: digestSchema, at: z.string() });
const review = z.object({
  title: z.string(), source: z.string(), digest: digestSchema,
  status: z.enum(['pending', 'approved', 'stale']), approvedAt: z.string().nullable(),
});
const reviewResult = z.object({ project, screen, review: review.nullable(), previousApproval: approval.nullable() });

function localOrigin(value) {
  if (typeof value !== 'string' || !/^http:\/\/127\.0\.0\.1:\d{1,5}\/?$/.test(value)) {
    throw new Error('Use a Policy Canvas origin in the form http://127.0.0.1:<port>.');
  }
  return new URL(value).origin;
}

function localCanvas(origin) {
  return async (path, schema) => {
    let response;
    try {
      response = await fetch(new URL(path, origin), {
        headers: { Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(4000),
      });
    } catch {
      throw new Error('Policy Canvas could not be reached at ' + origin + '. Start the project instance or check its port.');
    }
    if (response.status === 404) throw new Error('The project, screen, or review service was not found on this Policy Canvas instance.');
    if (!response.ok) throw new Error('Policy Canvas returned HTTP ' + response.status + '.');
    try { return schema.parse(await response.json()); }
    catch { throw new Error('The running Policy Canvas instance returned an incompatible review response.'); }
  };
}

function result(message, structuredContent) {
  return { content: [{ type: 'text', text: message }], structuredContent };
}

function reportError(action) {
  return async args => {
    try { return await action(args); }
    catch (error) { return { isError: true, content: [{ type: 'text', text: error.message }] }; }
  };
}

export async function runAgentReviewMcp({ origin: configuredOrigin, version }) {
  const origin = localOrigin(configuredOrigin);
  const request = localCanvas(origin);
  const server = new McpServer({ name: 'policy-canvas', version }, {
    instructions: 'Read the exact project and screen requested. Open reviewUrl in the client browser and ask the user to approve there. Only continue implementation after checking approval for the exact digest supplied by the review tool.',
  });
  const readReview = async (projectId, screenId) => {
    const snapshot = await request('/p/' + projectId + '/api/agent-review?screen=' + screenId, reviewResult);
    if (snapshot.project.id !== projectId || snapshot.screen.id !== screenId) {
      throw new Error('The review response does not match the requested project and screen.');
    }
    const link = new URL('/p/' + projectId + '/', origin);
    link.searchParams.set('screen', screenId);
    link.searchParams.set('panel', 'policy');
    if (snapshot.review) link.searchParams.set('draft', snapshot.review.digest);
    return { ...snapshot, reviewUrl: link.href };
  };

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

  const cardReady = await Promise.all([readFile(cardTemplate, 'utf8'), readFile(cardScript, 'utf8')]).then(
    ([html, script]) => html.replace('<!-- MCP card script -->', () => '<script>' + script.replace(/<\/script/gi, '<\\/script') + '</script>'),
    () => null,
  );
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
    return result([data.project.name + ' · ' + data.screen.title, data.reviewUrl, summary].join('\n'), data);
  });
  if (cardReady) {
    registerAppTool(server, 'policy_canvas_review', reviewTool, showReview);
    registerAppResource(server, resourceUri, resourceUri, { mimeType: RESOURCE_MIME_TYPE }, async () => ({
      contents: [{ uri: resourceUri, mimeType: RESOURCE_MIME_TYPE, text: cardReady }],
    }));
  } else {
    server.registerTool('policy_canvas_review', reviewTool, showReview);
  }

  server.registerTool('policy_canvas_review_status', {
    description: 'Check whether the exact Gherkin digest previously shown to the user is currently approved for this screen. A previous approval or a newer version never counts.',
    inputSchema: { projectId: projectIdSchema, screenId: screenIdSchema, digest: digestSchema },
    annotations: readOnly,
  }, reportError(async ({ projectId, screenId, digest }) => {
    const current = await readReview(projectId, screenId);
    const matches = current.review?.digest === digest;
    const status = matches ? current.review.status : current.review ? 'changed' : 'missing';
    const approvalStatus = {
      projectId, screenId, digest, status, approved: status === 'approved',
      approvedAt: status === 'approved' ? current.review.approvedAt : null,
      currentDigest: current.review?.digest ?? null, reviewUrl: current.reviewUrl,
    };
    return result('Approval for ' + digest + ': ' + status + '\n' + current.reviewUrl, approvalStatus);
  }));

  await server.connect(new StdioServerTransport());
}
