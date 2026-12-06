import { createServer } from 'node:http';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isReviewFrameId, parseReviewResponse } from '@policy-canvas/contracts';
import { createCodexConnector } from './lib/codex.mjs';
import { buildPrompt, contract, documentDraftFrom, documentInteraction, draftFrom, hash } from './lib/policy.mjs';
import { screenGallery } from './lib/screen-gallery.mjs';
import { attachAgentScreens } from './lib/agent-screens.mjs';
import { frameScript, isolatedStorage } from './lib/frame.mjs';

const port = Number(process.env.POLICY_CANVAS_PORT || 18473);
const origin = 'http://127.0.0.1:' + port;
const publicRoot = fileURLToPath(new URL('./public/', import.meta.url));
const reviewRoot = fileURLToPath(new URL('./apps/web/dist/', import.meta.url));
const defaultProjectRoot = fileURLToPath(new URL('./.local/project/', import.meta.url));
const projectRoot = resolve(process.env.POLICY_CANVAS_PROJECT || defaultProjectRoot);
const stateDirectory = resolve(process.env.POLICY_CANVAS_STATE || fileURLToPath(new URL('./.local/state/', import.meta.url)));
const statePath = resolve(stateDirectory, 'workspace.json');
const workspace = { history: [], revision: 0 };
let state = workspace;
mkdirSync(stateDirectory, { recursive: true, mode: 0o700 });
try { state = JSON.parse(readFileSync(statePath, 'utf8')); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
if (!state.screens) {
  const { revision, id: _id, issue: _issue, ...legacy } = state;
  state = { revision, screens: Object.hasOwn(legacy, 'draft') || legacy.history?.length ? { layout: legacy } : {} };
}
let project = null;
let asset = '';
let board = '';
let demo = '';
let screenImages = new Map();
let screens = new Map();
let policies = new Map();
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
    const attached = attachAgentScreens(canvasBundle.toString('utf8'), projectRoot);
    board = attached.board;
    screenImages = attached.images;
    if (attached.inventory) project = { ...project, name: 'U NAD Agent', inventory: attached.inventory };
    demo = canvasDemo.toString('utf8');
    const embedded = /<script type="application\/json" id="policy-canvas-data">([^<]*)<\/script>/.exec(board);
    if (!embedded) throw new Error('Canvas artboards missing');
    const catalog = JSON.parse(embedded[1]);
    screens = new Map(catalog.frames.map(({ id, title, device, surface, notes, imageUrl, width, height, commit, artifact, capture, policyIds }) =>
      [id, { id, title, device, surface, notes, imageUrl, width, height, commit, artifact, capture, policyIds }]));
    policies = new Map(catalog.policies.map(({ id, title, markdown, status, source, scenarios }) =>
      [id, { id, title, markdown, status, source, scenarios, digest: hash(markdown) }]));
  }
} catch (error) {
  project = null;
  asset = '';
  board = '';
  demo = '';
  screenImages = new Map();
  screens = new Map();
  policies = new Map();
  if (error.code !== 'ENOENT') console.error('제품 프레임 해시를 확인해 주세요.');
}
if (asset && !asset.includes('<script>')) throw new Error('제품 프레임의 어댑터 위치를 확인해 주세요.');
const requestKey = randomBytes(24).toString('hex');
const inspectionKey = randomBytes(32);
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
const screenWork = id => state.screens[id] ?? { history: [] };
const executable = work => work.draft?.manifest.interaction === contract.interaction;
function canApprove(work, id) {
  const manifest = work.draft?.manifest;
  if (!project || !manifest || (manifest.frameId ?? 'layout') !== id) return false;
  const frame = screens.get(id);
  if (manifest.interaction === documentInteraction) {
    return Boolean(frame && manifest.artifact === (frame.artifact || project.artifact) &&
      manifest.commit === (frame.commit || project.commit));
  }
  return executable(work) && manifest.artifact === project.artifact;
}
const currentApproval = (work, id) => canApprove(work, id) && work.approved?.digest === work.draft.digest;
const storeScreen = (id, work) => save({ revision: state.revision + 1, screens: { ...state.screens, [id]: work } });
function withDraft(work, draft, frameId) {
  if (draft.digest === work.draft?.digest) return work;
  if (reviewToken?.frameId === frameId) reviewToken = null;
  const active = work.approved?.digest === work.draft?.digest && work.draft ?
    { draft: work.draft, approved: work.approved, review: work.review } : work.active;
  return { ...work, active, previous: work.draft?.source, draft, approved: null, review: null };
}
function inspection(id, digest, until) {
  return createHmac('sha256', inspectionKey).update(JSON.stringify([id, digest, state.revision, until])).digest();
}
function inspected(body, frameId) {
  if (typeof body.inspection !== 'string' || !/^\d{13}\.[a-f0-9]{64}$/.test(body.inspection)) return false;
  const [until, signature] = body.inspection.split('.');
  return Number(until) > Date.now() &&
    timingSafeEqual(inspection(frameId, body.digest, until), Buffer.from(signature, 'hex'));
}
function frameContext(frame) {
  const { id, title, device, surface, notes } = frame;
  return { id, title, device, surface, notes };
}
function catalogContext(frame, refs) {
  const direct = new Set([frame, ...refs].flatMap(item => item.policyIds ?? []));
  return [...policies.values()].map(policy => ({
    id: policy.id, title: policy.title, status: policy.status ?? '승인 정책',
    appliesToTargetOrReference: direct.has(policy.id),
    excerpt: policy.markdown.split(/\r?\n/).find(line => line.trim() && !/^[#`@-]/.test(line))?.slice(0, 480),
  }));
}
function basePolicy(id, frame, work) {
  if (id == null) return;
  if (typeof id !== 'string') reject('수정할 기존 정책을 확인해 주세요.');
  if (id === 'workspace:approved') {
    const draft = (work.approved ? work.draft : work.active?.draft);
    if (draft) return { id, title: draft.title, digest: draft.digest, markdown: draft.source };
  }
  const policy = work.links?.find(item => item.id === id) ??
    (frame.policyIds.includes(id) ? policies.get(id) : undefined);
  if (!policy) reject('작업 대상에 연결된 기존 정책을 먼저 확인해 주세요.', 409);
  const { title, markdown, digest } = policy;
  return { id, title, markdown, digest };
}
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
  ['/review-pilot', ['index.html', 'text/html', reviewRoot]],
  ['/review-pilot-assets/main.js', ['review-pilot-assets/main.js', 'text/javascript', reviewRoot]],
  ['/review-pilot-assets/main.css', ['review-pilot-assets/main.css', 'text/css', reviewRoot]],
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
      const [file, type, directory = publicRoot] = staticFiles.get(url.pathname);
      let content;
      try { content = readFileSync(resolve(directory, file)); }
      catch (error) {
        if (directory === reviewRoot && error.code === 'ENOENT') {
          reject('읽기 전용 검토 패널을 먼저 빌드해 주세요.', 404);
        }
        throw error;
      }
      res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
      res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' });
      return res.end(content);
    }
    if (req.method === 'GET' && url.pathname.startsWith('/agent-screens/')) {
      const image = screenImages.get(url.pathname.slice('/agent-screens/'.length));
      if (!image) reject('등록된 제품 화면을 찾지 못했습니다.', 404);
      res.writeHead(200, { 'Content-Type': image.type, 'Content-Length': image.bytes.length,
        'Cache-Control': 'private, max-age=300' });
      return res.end(image.bytes);
    }
    if (req.method === 'GET' && url.pathname === '/screens') {
      if (!project?.inventory) reject('제품 화면 목록을 연결해 주세요.', 404);
      res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'");
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(screenGallery(screens.values()));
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
        const target = screenWork(reviewToken?.frameId);
        if (reviewToken?.token !== token || reviewToken.digest !== target.draft?.digest || !currentApproval(target, reviewToken.frameId)) {
          reject('이 프레임에 대한 검수 권한이 만료됐습니다.', 409);
        }
        adapter += frameScript({ ...target.draft.manifest, token });
      }
      const html = asset.replace('<script>', () => adapter + '<script>')
        .replace('maxlength="4096" autofocus>', 'maxlength="4096">');
      res.setHeader('Content-Security-Policy', "sandbox allow-scripts allow-forms; frame-ancestors 'self'; form-action 'none'");
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(html);
    }
    if (req.method === 'GET' && url.pathname === '/api/workspace') {
      return respond(res, 200, { state, project, requestKey, policies: [...policies.values()] });
    }
    if (req.method === 'GET' && url.pathname === '/api/review-pilot') {
      const id = url.searchParams.get('screen');
      if (!isReviewFrameId(id)) reject('검토할 화면 ID를 확인해 주세요.', 400);
      const frame = screens.get(id);
      if (!frame) reject('검토할 화면을 찾지 못했습니다.', 404);
      const work = screenWork(id);
      const draft = [work, work.active].find(record => record && currentApproval(record, id))?.draft;
      return respond(res, 200, parseReviewResponse({
        frame,
        review: draft ? { title: draft.title, source: draft.source, digest: draft.digest, status: 'approved' } : null,
      }));
    }
    if (req.method === 'GET' && url.pathname === '/api/models') {
      return respond(res, 200, await connector.detect(url.searchParams.get('refresh') === '1'));
    }
    if (req.method !== 'POST' || !url.pathname.startsWith('/api/')) reject('요청한 화면을 찾지 못했습니다.', 404);
    if (req.headers.origin !== origin || req.headers['x-policy-session'] !== requestKey) reject('이 브라우저의 작업 세션을 확인해 주세요.', 403);
    const body = await json(req);
    if (busy) reject('앞선 작업이 끝난 뒤 다시 시도해 주세요.', 409);
    sameRevision(body);
    const frameId = body.frameId ?? 'layout';
    if (!['/api/dialogue', '/api/draft', '/api/link-policy', '/api/inspect-draft', '/api/approve', '/api/run', '/api/review'].includes(url.pathname)) reject('요청한 동작을 찾지 못했습니다.', 404);
    if (typeof frameId !== 'string' || (screens.size ? !screens.has(frameId) : frameId !== 'layout')) {
      reject('캔버스에서 작업할 화면을 선택해 주세요.', 409);
    }
    const frame = screens.get(frameId);
    const work = screenWork(frameId);
    busy = true;
    try {
      if (url.pathname === '/api/link-policy') {
        const policy = policies.get(body.policyId);
        if (!frame || !policy || body.digest !== policy.digest) reject('기존 정책의 현재 원문을 다시 확인해 주세요.', 409);
        if (!frame.policyIds.includes(policy.id) && !work.links?.some(link => link.id === policy.id)) {
          storeScreen(frameId, { ...work, links: [...(work.links ?? []), { ...policy, scenarios: [] }] });
        }
      } else if (url.pathname === '/api/draft') {
        if (!frame) reject('캔버스에서 정책을 작성할 화면을 선택해 주세요.', 409);
        let draft;
        try { draft = documentDraftFrom(body.input, project, frame, work.draft?.base); }
        catch (error) { reject(error.message); }
        const next = withDraft(work, draft, frameId);
        if (next !== work) storeScreen(frameId, next);
      } else if (url.pathname === '/api/dialogue') {
        const propose = body.intent === 'propose';
        if (!propose && body.intent !== 'chat') reject('정책 대화 유형을 확인해 주세요.');
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        if (text.length > 3500 || (!text && !propose) || (propose && !text && !work.history.length)) {
          reject('정책의 목적이나 수정할 내용을 입력해 주세요.');
        }
        if (!frame) reject('캔버스에서 정책을 작성할 화면을 선택해 주세요.', 409);
        const refIds = body.references ?? [];
        if (!Array.isArray(refIds) || refIds.length > 5 || new Set(refIds).size !== refIds.length ||
            refIds.some(id => id === frameId || !screens.has(id))) reject('작업 대상과 참고 화면을 확인해 주세요.');
        const refs = refIds.map(id => screens.get(id));
        const base = basePolicy(body.basePolicyId, frame, work);
        const documentOnly = Boolean(base) || frame.capture || frame.surface !== '일반 챗봇' ||
          work.draft?.manifest.interaction === documentInteraction;
        if (typeof body.model !== 'string' || body.model.length > 100) reject('Codex 모델을 선택해 주세요.');
        const user = { role: 'user', text: text || '지금까지 합의한 정책으로 Gherkin 초안을 작성해 주세요.' };
        if (work.history.length >= 80) reject('이 화면의 대화가 40회에 도달했습니다.');
        const history = [...work.history, user];
        const catalog = catalogContext(frame, refs);
        const context = { references: refs.map(frameContext), catalog,
          basePolicy: base ? { ...base, markdown: base.markdown.slice(0, 12000) } : null };
        const result = await connector.collaborate(body.model, buildPrompt(history, body.intent, work.draft, frame, documentOnly, context), documentOnly);
        const reply = typeof result?.reply === 'string' ? result.reply.trim() : '';
        if ((!reply && !result?.proposal) || reply.length > 8000) reject('정책 답변 형식을 확인해 주세요.');
        const recommendedPolicyId = policies.has(result?.recommendedPolicyId) ? result.recommendedPolicyId : null;
        const answer = { role: 'assistant', text: reply || '검토할 Gherkin 초안을 작성했습니다.', model: body.model, recommendedPolicyId,
          draftReady: result?.readyToDraft === true && !(propose && result.proposal) };
        let next = { ...work, history: [...history, answer] };
        if (propose && result.proposal) {
          const draft = documentOnly ? documentDraftFrom(result.proposal, project, frame, base) : draftFrom(result.proposal, project, frame);
          next = withDraft(next, draft, frameId);
        }
        storeScreen(frameId, next);
      } else if (url.pathname === '/api/inspect-draft') {
        if (!canApprove(work, frameId) || body.digest !== work.draft.digest) reject('현재 작업 화면의 Gherkin 원문을 다시 불러와 주세요.', 409);
        const until = String(Date.now() + 30 * 60_000);
        return respond(res, 200, { source: work.draft.source, inspection: until + '.' + inspection(frameId, body.digest, until).toString('hex') });
      } else if (url.pathname === '/api/approve') {
        if (!canApprove(work, frameId) || body.digest !== work.draft.digest || !inspected(body, frameId)) {
          reject('이 버전의 Gherkin 원문을 다시 열어 확인해 주세요.', 409);
        }
        if (!currentApproval(work, frameId)) storeScreen(frameId, { ...work, approved: { digest: work.draft.digest, at: new Date().toISOString() } });
      } else if (url.pathname === '/api/run') {
        if (!currentApproval(work, frameId)) reject('선택한 화면의 Gherkin 원문을 먼저 승인해 주세요.', 409);
        if (!executable(work)) reject('이 정책에 연결된 실행 시나리오가 없습니다.', 409);
        reviewToken = { token: randomBytes(24).toString('hex'), digest: work.draft.digest, frameId };
        return respond(res, 200, { frame: '/frame?run=' + reviewToken.token, token: reviewToken.token, frameId });
      } else if (url.pathname === '/api/review') {
        if (!reviewToken || body.token !== reviewToken.token || reviewToken.frameId !== frameId ||
            reviewToken.digest !== work.draft?.digest || !currentApproval(work, frameId)) {
          reject('승인된 프레임에서 시나리오를 다시 실행해 주세요.', 409);
        }
        reviewToken = null;
        storeScreen(frameId, { ...work, review: { digest: work.draft.digest, at: new Date().toISOString() } });
      }
      return respond(res, 200, state);
    } finally { busy = false; }
  } catch (error) {
    if (!(error instanceof HttpError)) console.error(error.name + ' ' + (error.code ?? 'operation'));
    if (!res.headersSent) respond(res, error.status || 502, {
      error: error instanceof HttpError || error.constructor === Error && !error.code ? error.message : '작업을 완료하지 못했습니다. 로컬 서비스를 확인해 주세요.',
    });
    else res.end();
  }
}).listen(port, '127.0.0.1', () => console.log('정책 캔버스 ' + origin));
