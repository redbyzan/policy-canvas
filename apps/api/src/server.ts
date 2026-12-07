import express, { type ErrorRequestHandler } from 'express';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createProjectHandler, HttpError, respond } from './project.js';
import { defaultProjectId, loadProjects } from './project-registry.js';

const port = Number(process.env.POLICY_CANVAS_PORT || 18473);
const origin = 'http://127.0.0.1:' + port;
const localRoot = fileURLToPath(new URL('../../../.local/', import.meta.url));
const projects = loadProjects(
  resolve(process.env.POLICY_CANVAS_PROJECTS || resolve(localRoot, 'projects.json')),
  resolve(process.env.POLICY_CANVAS_PROJECT || resolve(localRoot, 'project')),
  resolve(process.env.POLICY_CANVAS_STATE || resolve(localRoot, 'state')),
);
const projectList = projects.map(({ id, name, repository }) => ({ id, name, repository }));
const handlers = new Map(projects.map(project => [project.id, createProjectHandler(project, projectList, origin)]));

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (req.headers.host !== '127.0.0.1:' + port) return respond(res, 421, { error: '로컬 시범 주소를 사용해 주세요.' });
  next();
});
app.use(async (req, res) => {
  const url = new URL(req.originalUrl, origin);
  const scoped = /^\/p\/([a-z0-9-]{1,64})(?=\/|$)/.exec(url.pathname);
  const id = scoped?.[1] ?? defaultProjectId;
  const prefix = scoped?.[0] ?? '';
  const handle = handlers.get(id);
  if (!handle) return respond(res, 404, { error: '연결된 프로젝트를 찾지 못했습니다.' });
  if (prefix) url.pathname = url.pathname.slice(prefix.length) || '/';
  return handle(req, res, url, prefix);
});

const handleError: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
  const code = error instanceof Error && 'code' in error ? error.code : undefined;
  if (!(error instanceof HttpError)) {
    console.error((error instanceof Error ? error.name : 'Error') + ' ' + (code ?? 'operation'));
  }
  if (res.headersSent) {
    res.end();
    return;
  }
  const status = error instanceof Error && 'status' in error && typeof error.status === 'number' ? error.status : 502;
  respond(res, status, {
    error: error instanceof HttpError || (error instanceof Error && error.constructor === Error && !code)
      ? error.message : '작업을 완료하지 못했습니다. 로컬 서비스를 확인해 주세요.',
  });
};
app.use(handleError);
app.listen(port, '127.0.0.1', () => console.log('정책 캔버스 ' + origin));
