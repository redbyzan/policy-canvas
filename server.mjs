import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCodexConnector } from './lib/codex.mjs';
import { buildPrompt, draftFrom, hash } from './lib/policy.mjs';
import { frameScript, isolatedStorage } from './lib/frame.mjs';

const port = Number(process.env.POLICY_CANVAS_PORT || 18473);
const origin = 'http://127.0.0.1:' + port;
const publicRoot = fileURLToPath(new URL('./public/', import.meta.url));
const projectRoot = fileURLToPath(new URL('./.local/project/', import.meta.url));
const stateDirectory = resolve(process.env.POLICY_CANVAS_STATE || fileURLToPath(new URL('./.local/state/', import.meta.url)));
const statePath = resolve(stateDirectory, 'workspace.json');
const workspace = { history: [], revision: 0 };
let state = workspace;
mkdirSync(stateDirectory, { recursive: true, mode: 0o700 });
try { state = JSON.parse(readFileSync(statePath, 'utf8')); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
const { issue: previousIssue, id: previousWorkspaceId, ...currentWorkspace } = state;
if (previousIssue || previousWorkspaceId) save(currentWorkspace);
let project = null;
let asset = '';
let board = '';
let demo = '';
try {
  project = JSON.parse(readFileSync(resolve(projectRoot, 'project.json'), 'utf8'));
  const bundle = readFileSync(resolve(projectRoot, 'chat.html'));
  if (hash(bundle) !== project.artifact) throw new Error('Artifact hash mismatch');
  asset = bundle.toString('utf8');
  if (project.canvas) {
    const canvasBundle = readFileSync(resolve(projectRoot, 'canvas.html'));
    const canvasDemo = readFileSync(resolve(projectRoot, 'chat-demo.html'));
    if (hash(canvasBundle) !== project.canvas.board || hash(canvasDemo) !== project.canvas.demo) {
      throw new Error('Canvas artifact hash mismatch');
    }
    board = canvasBundle.toString('utf8');
    demo = canvasDemo.toString('utf8');
  }
} catch (error) {
  project = null;
  asset = '';
  if (error.code !== 'ENOENT') console.error('제품 프레임 해시를 확인해 주세요.');
}
if (asset && !asset.includes('<script>')) throw new Error('제품 프레임의 어댑터 위치를 확인해 주세요.');
const requestKey = randomBytes(24).toString('hex');
const connector = createCodexConnector();
let busy = false;
let reviewToken = null;

function save(next) {
  const temporary = statePath + '.next';
  writeFileSync(temporary, JSON.stringify(next, null, 2), { mode: 0o600 });
  renameSync(temporary, statePath);
  state = next;
}
function respond(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const reject = (message, status = 422) => { throw new HttpError(status, message); };
const currentApproval = () => state.approved?.digest === state.draft?.digest && Boolean(state.draft);
const sameProject = () => project && state.draft?.manifest.artifact === project.artifact;
const sameRevision = body => {
  if (body.revision !== state.revision) reject('새로운 정책 변경이 있습니다. 페이지를 새로 열어 주세요.', 409);
};
async function json(req) {
  if (req.headers['content-type'] !== 'application/json') reject('JSON 요청이 필요합니다.', 415);
  let size = 0;
  const chunks = [];
  for await (const part of req) {
    size += part.length;
    if (size > 24_000) reject('입력이 너무 깁니다.', 413);
    chunks.push(part);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks));
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch { /* invalid JSON */ }
  reject('요청 내용을 확인해 주세요.', 400);
}
const staticFiles = new Map([
  ['/', ['index.html', 'text/html']], ['/app.js', ['app.js', 'text/javascript']],
  ['/styles.css', ['styles.css', 'text/css']],
]);

createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (req.headers.host !== '127.0.0.1:' + port) return respond(res, 421, { error: '로컬 시범 주소를 사용해 주세요.' });
  try {
    const url = new URL(req.url, origin);
    if (req.method === 'GET' && url.pathname === '/favicon.ico') {
      res.writeHead(204);
      return res.end();
    }
    if (req.method === 'GET' && staticFiles.has(url.pathname)) {
      const [file, type] = staticFiles.get(url.pathname);
      res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
      res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' });
      return res.end(readFileSync(resolve(publicRoot, file)));
    }
    if (req.method === 'GET' && (url.pathname === '/canvas-board' || url.pathname === '/chat-demo.html')) {
      if (!board || !demo) reject('프로젝트의 캔버스 빌드를 연결해 주세요.', 404);
      res.setHeader('Content-Security-Policy', "frame-ancestors 'self'");
      if (url.pathname === '/chat-demo.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(demo);
      }
      const css = readFileSync(resolve(publicRoot, 'canvas-bridge.css'), 'utf8');
      const script = readFileSync(resolve(publicRoot, 'canvas-bridge.js'), 'utf8');
      const end = board.lastIndexOf('</body>');
      const styled = board.slice(0, end) + '<style>' + css + '</style><script>' +
        script.replace(/<\/script/gi, '<\\/script') + '</script>' + board.slice(end);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(styled);
    }
    if (req.method === 'GET' && url.pathname === '/frame') {
      if (!asset) reject('제품 프레임을 연결해 주세요.', 404);
      let adapter = isolatedStorage;
      const token = url.searchParams.get('run');
      if (token) {
        if (reviewToken?.token !== token || reviewToken.digest !== state.draft?.digest || !currentApproval() || !sameProject()) {
          reject('이 프레임에 대한 검수 권한이 만료됐습니다.', 409);
        }
        adapter += frameScript({ ...state.draft.manifest, token });
      }
      const html = asset.replace('<script>', () => adapter + '<script>')
        .replace('maxlength="4096" autofocus>', 'maxlength="4096">');
      res.setHeader('Content-Security-Policy', "sandbox allow-scripts allow-forms; frame-ancestors 'self'; form-action 'none'");
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(html);
    }
    if (req.method === 'GET' && url.pathname === '/api/workspace') {
      return respond(res, 200, { state, project, requestKey });
    }
    if (req.method === 'GET' && url.pathname === '/api/models') {
      return respond(res, 200, await connector.detect(url.searchParams.get('refresh') === '1'));
    }
    if (req.method !== 'POST' || !url.pathname.startsWith('/api/')) reject('요청한 화면을 찾지 못했습니다.', 404);
    if (req.headers.origin !== origin || req.headers['x-policy-session'] !== requestKey) reject('이 브라우저의 작업 세션을 확인해 주세요.', 403);
    const body = await json(req);
    if (busy) reject('앞선 작업이 끝난 뒤 다시 시도해 주세요.', 409);
    sameRevision(body);
    busy = true;
    try {
      if (url.pathname === '/api/dialogue') {
        const propose = body.intent === 'propose';
        if (!propose && body.intent !== 'chat') reject('정책 대화 유형을 확인해 주세요.');
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        if (text.length > 3500 || (!text && !propose) || (propose && !text && !state.history.length)) {
          reject('정책의 목적이나 수정할 내용을 입력해 주세요.');
        }
        if (typeof body.model !== 'string' || body.model.length > 100) reject('Codex 모델을 선택해 주세요.');
        const user = { role: 'user', text: text || '지금까지 합의한 정책으로 Gherkin 초안을 작성해 주세요.' };
        if (state.history.length >= 80) reject('이 시범 작업 공간의 대화가 40회에 도달했습니다.');
        const history = [...state.history, user];
        const result = await connector.collaborate(body.model, buildPrompt(history, body.intent, state.draft));
        const reply = typeof result?.reply === 'string' ? result.reply.trim() : '';
        if ((!reply && !result?.proposal) || reply.length > 8000) reject('정책 답변 형식을 확인해 주세요.');
        let next = { ...state, history: [...history, { role: 'assistant', text: reply || '검토할 Gherkin 초안을 작성했습니다.', model: body.model }] };
        if (propose && result.proposal) {
          const draft = draftFrom(result.proposal, project);
          if (draft.digest !== state.draft?.digest) {
            next = { ...next, previous: state.draft?.source, draft, approved: null, review: null };
            reviewToken = null;
          }
        }
        save({ ...next, revision: next.revision + 1 });
      } else if (url.pathname === '/api/approve') {
        if (!sameProject() || body.digest !== state.draft.digest) reject('현재 프로젝트의 Gherkin 원문을 확인해 주세요.', 409);
        if (!currentApproval()) save({ ...state, revision: state.revision + 1, approved: { digest: state.draft.digest, at: new Date().toISOString() } });
      } else if (url.pathname === '/api/run') {
        if (!sameProject() || !currentApproval()) reject('현재 Gherkin 원문을 먼저 승인해 주세요.', 409);
        reviewToken = { token: randomBytes(24).toString('hex'), digest: state.draft.digest };
        return respond(res, 200, { frame: '/frame?run=' + reviewToken.token, token: reviewToken.token });
      } else if (url.pathname === '/api/review') {
        if (!reviewToken || body.token !== reviewToken.token || reviewToken.digest !== state.draft?.digest ||
            !sameProject() || !currentApproval()) reject('승인된 프레임에서 시나리오를 다시 실행해 주세요.', 409);
        reviewToken = null;
        save({ ...state, revision: state.revision + 1, review: { digest: state.draft.digest, at: new Date().toISOString() } });
      } else reject('요청한 동작을 찾지 못했습니다.', 404);
      return respond(res, 200, state);
    } finally { busy = false; }
  } catch (error) {
    if (!(error instanceof HttpError)) console.error(error.name + ' ' + (error.code ?? 'operation'));
    if (!res.headersSent) respond(res, error.status || 502, {
      error: error instanceof HttpError || error.constructor === Error && !error.code ? error.message : '작업을 완료하지 못했습니다. 로컬 서비스를 확인해 주세요.',
    });
    else res.end();
  }
}).listen(port, '127.0.0.1', () => console.log('정책캔버스 ' + origin));
