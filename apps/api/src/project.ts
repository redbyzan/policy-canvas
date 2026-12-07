import type { Request, Response } from 'express';
import type { IncomingMessage } from 'node:http';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isReviewFrameId, parseReviewResponse } from '@policy-canvas/contracts';
import { createCodexConnector } from '../../../lib/codex.mjs';
import { buildPrompt, contract, documentDraftFrom, documentInteraction, draftFrom, hash, normalizeFollowUp,
  type Draft, type Frame, type Message, type Policy, type Project } from '../../../lib/policy.mjs';
import { screenGallery } from '../../../lib/screen-gallery.mjs';
import { attachAgentScreens } from '../../../lib/agent-screens.mjs';
import { frameScript, isolatedStorage } from '../../../lib/frame.mjs';
import { readWorkspace, type ScreenWork, type Workspace } from './workspace.js';
import { defaultProjectId, type ProjectEntry, type ProjectLocation } from './project-registry.js';

const publicRoot = fileURLToPath(new URL('../../../public/', import.meta.url));
const reviewRoot = fileURLToPath(new URL('../../web/dist/', import.meta.url));
const connector = createCodexConnector();

function errorCode(error: unknown) {
  return error instanceof Error && 'code' in error ? error.code : undefined;
}

export function respond(res: Response, status: number, value: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}
export class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
function reject(message: string, status = 422): never {
  throw new HttpError(status, message);
}
export async function json(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (req.headers['content-type'] !== 'application/json') reject('JSON 요청이 필요합니다.', 415);
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const part of req) {
    size += part.length;
    if (size > 24_000) reject('입력이 너무 깁니다.', 413);
    chunks.push(part);
  }
  try {
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (body && typeof body === 'object' && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch { /* invalid JSON */ }
  reject('요청 내용을 확인해 주세요.', 400);
}
const staticFiles = new Map<string, [file: string, type: string, directory?: string]>([
  ['/', ['index.html', 'text/html']], ['/app.js', ['app.js', 'text/javascript']],
  ['/styles.css', ['styles.css', 'text/css']],
  ['/composer-suggestion.js', ['composer-suggestion.js', 'text/javascript']],
  ['/projects', ['projects.html', 'text/html']],
  ['/settings', ['projects.html', 'text/html']],
  ['/projects.js', ['projects.js', 'text/javascript']],
  ['/projects.css', ['projects.css', 'text/css']],
  ['/review-pilot', ['index.html', 'text/html', reviewRoot]],
  ['/review-pilot-assets/main.js', ['review-pilot-assets/main.js', 'text/javascript', reviewRoot]],
  ['/review-pilot-assets/main.css', ['review-pilot-assets/main.css', 'text/css', reviewRoot]],
]);

export function createProjectHandler(location: ProjectLocation, listProjects: () => ProjectEntry[], origin: string,
  isCurrent: () => boolean, strictBuild = false) {
  const { id, name, projectRoot, stateDirectory } = location;
  const statePath = resolve(stateDirectory, 'workspace.json');
  let state = readWorkspace({ history: [], revision: 0 });
  mkdirSync(stateDirectory, { recursive: true, mode: 0o700 });
  try { state = readWorkspace(JSON.parse(readFileSync(statePath, 'utf8'))); }
  catch (error) { if (errorCode(error) !== 'ENOENT') throw error; }

  let project: Project | null = null;
  let asset = '';
  let board = '';
  let demo = '';
  let screenImages: ReturnType<typeof attachAgentScreens>['images'] = new Map();
  let screens = new Map<string, Frame>();
  let policies = new Map<string, Policy & { digest: string }>();
  if (projectRoot) try {
    const loaded: Project = JSON.parse(readFileSync(resolve(projectRoot, 'project.json'), 'utf8'));
    if (strictBuild && (!/^[0-9a-f]{40}$/.test(loaded.commit) || !loaded.canvas || !/^[0-9a-f]{64}$/.test(loaded.artifact))) {
      throw new Error('화면 빌드의 기준 커밋과 산출물 지문이 필요합니다.');
    }
    project = loaded;
    if (!loaded.canvas || loaded.canvas.demo) {
      const bundle = readFileSync(resolve(projectRoot, 'chat.html'));
      if (hash(bundle) !== loaded.artifact) throw new Error('Artifact hash mismatch');
      asset = bundle.toString('utf8');
    }
    if (loaded.canvas) {
      const canvasBundle = readFileSync(resolve(projectRoot, 'canvas.html'));
      if (hash(canvasBundle) !== loaded.canvas.board) throw new Error('Canvas artifact hash mismatch');
      if (loaded.canvas.demo) {
        const canvasDemo = readFileSync(resolve(projectRoot, 'chat-demo.html'));
        if (hash(canvasDemo) !== loaded.canvas.demo) throw new Error('Canvas demo artifact hash mismatch');
        demo = canvasDemo.toString('utf8');
      }
      const attached = attachAgentScreens(canvasBundle.toString('utf8'), projectRoot);
      board = attached.board;
      screenImages = attached.images;
      if (attached.inventory) project = { ...project, name, inventory: attached.inventory };
      const embedded = /<script type="application\/json" id="policy-canvas-data">([^<]*)<\/script>/.exec(board);
      if (!embedded?.[1]) throw new Error('Canvas artboards missing');
      const catalog: { frames: Frame[]; policies: Policy[] } = JSON.parse(embedded[1]);
      if (strictBuild && (!board.includes('id="canvas-world"') || !board.includes('id="policy-canvas-viewport"') ||
          !board.includes('</body>') || !catalog.frames.length || new Set(catalog.frames.map(frame => frame.id)).size !== catalog.frames.length ||
          catalog.frames.some(frame => !isReviewFrameId(frame.id) || typeof frame.title !== 'string' || !frame.title.trim() ||
            typeof frame.device !== 'string' || typeof frame.surface !== 'string' || typeof frame.notes !== 'string' ||
            !Array.isArray(frame.policyIds)))) {
        throw new Error('화면 목록과 고유 화면 ID를 확인해 주세요.');
      }
      screens = new Map(catalog.frames.map(({ id, title, device, surface, notes, imageUrl, width, height, commit, artifact, capture, policyIds }) =>
        [id, { id, title, device, surface, notes, imageUrl, width, height, commit, artifact, capture, policyIds }]));
      policies = new Map(catalog.policies.map(({ id, title, markdown, status, source, scenarios }) =>
        [id, { id, title, markdown, status, source, scenarios, digest: hash(markdown) }]));
    }
  } catch (error) {
    if (strictBuild) throw new HttpError(422, '화면 빌드의 파일, 지문 또는 화면 목록을 확인해 주세요.');
    project = null;
    asset = '';
    board = '';
    demo = '';
    screenImages = new Map();
    screens = new Map();
    policies = new Map();
    if (errorCode(error) !== 'ENOENT') console.error('제품 프레임 해시를 확인해 주세요.');
  }
  if (asset && !asset.includes('<script>')) throw new HttpError(422, '제품 프레임의 어댑터 위치를 확인해 주세요.');
  const requestKey = randomBytes(24).toString('hex');
  const inspectionKey = randomBytes(32);
  let busy = false;
  let reviewToken: { token: string; digest: string; frameId: string } | null = null;

  function save(next: Workspace) {
    const temporary = statePath + '.next';
    writeFileSync(temporary, JSON.stringify(next, null, 2), { mode: 0o600 });
    renameSync(temporary, statePath);
    state = next;
  }
  const screenWork = (id: string): ScreenWork => state.screens[id] ?? { history: [] };
  const executable = (work: Pick<ScreenWork, 'draft'>) => work.draft?.manifest.interaction === contract.interaction;
  function canApprove<T extends Pick<ScreenWork, 'draft'>>(work: T, id: string): work is T & { draft: Draft } {
    const manifest = work.draft?.manifest;
    if (!project || !manifest || (manifest.frameId ?? 'layout') !== id) return false;
    const frame = screens.get(id);
    if (screens.size && !frame) return false;
    if (manifest.interaction === documentInteraction) {
      return Boolean(frame && manifest.artifact === (frame.artifact || project.artifact) &&
        manifest.commit === (frame.commit || project.commit));
    }
    return Boolean(asset) && executable(work) && manifest.artifact === project.artifact &&
      (!manifest.commit || manifest.commit === project.commit);
  }
  function currentApproval<T extends Pick<ScreenWork, 'draft' | 'approved'>>(work: T, id: string): work is T & { draft: Draft; approved: NonNullable<T['approved']> } {
    return canApprove(work, id) && work.approved?.digest === work.draft.digest;
  }
  const storeScreen = (id: string, work: ScreenWork) => save({ revision: state.revision + 1, screens: { ...state.screens, [id]: work } });
  function withDraft(work: ScreenWork, draft: Draft, frameId: string): ScreenWork {
    if (draft.digest === work.draft?.digest) return work;
    if (reviewToken?.frameId === frameId) reviewToken = null;
    const prior = work.draft && work.approved?.digest === work.draft.digest
      ? { draft: work.draft, approved: work.approved, review: work.review } : undefined;
    const history = work.approvalHistory ?? [];
    const archive = [prior, work.active].filter(item => item?.approved && item.draft);
    const approvalHistory = [...new Map([...history, ...archive].map(item => [item?.approved ? item.approved.digest + ':' + item.approved.at : '', item])).values()]
      .filter(item => item !== undefined);
    return { ...work, ...(approvalHistory.length ? { approvalHistory } : {}), active: prior ?? work.active,
      previous: work.draft?.source, draft, approved: null, review: null };
  }
  function inspection(id: string, digest: unknown, until: string) {
    return createHmac('sha256', inspectionKey).update(JSON.stringify([id, digest, state.revision, until])).digest();
  }
  function inspected(body: Record<string, unknown>, frameId: string) {
    if (typeof body.inspection !== 'string' || !/^\d{13}\.[a-f0-9]{64}$/.test(body.inspection)) return false;
    const until = body.inspection.slice(0, 13);
    const signature = body.inspection.slice(14);
    return Number(until) > Date.now() &&
      timingSafeEqual(inspection(frameId, body.digest, until), Buffer.from(signature, 'hex'));
  }
  function frameContext(frame: Frame) {
    const { id, title, device, surface, notes } = frame;
    return { id, title, device, surface, notes };
  }
  function catalogContext(frame: Frame, refs: Frame[]) {
    const direct = new Set([frame, ...refs].flatMap(item => item.policyIds ?? []));
    return [...policies.values()].map(policy => ({
      id: policy.id, title: policy.title, status: policy.status ?? '승인 정책',
      appliesToTargetOrReference: direct.has(policy.id),
      excerpt: policy.markdown.split(/\r?\n/).find(line => line.trim() && !/^[#`@-]/.test(line))?.slice(0, 480),
    }));
  }
  function basePolicy(id: unknown, frame: Frame, work: ScreenWork) {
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
  const sameRevision = (body: Record<string, unknown>) => {
    if (body.revision !== state.revision) reject('새로운 정책 변경이 있습니다. 페이지를 새로 열어 주세요.', 409);
  };
  async function handle(req: Request, res: Response, url: URL, prefix: string) {
    if (req.method === 'GET' && url.pathname === '/favicon.ico') {
      res.writeHead(204);
      return res.end();
    }
    const staticFile = staticFiles.get(url.pathname);
    if (req.method === 'GET' && staticFile) {
      const [file, type, directory = publicRoot] = staticFile;
      let content;
      try { content = readFileSync(resolve(directory, file)); }
      catch (error) {
        if (directory === reviewRoot && errorCode(error) === 'ENOENT') {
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
      if (!screens.size || (id === defaultProjectId && !project?.inventory)) reject('제품 화면 목록을 연결해 주세요.', 404);
      res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'self'; frame-ancestors 'none'; base-uri 'none'");
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(screenGallery(screens.values(), name, prefix));
    }
    if (req.method === 'GET' && (url.pathname === '/canvas-board' || url.pathname === '/chat-demo.html')) {
      if (url.pathname === '/canvas-board' ? !board : !demo) reject('프로젝트의 캔버스 빌드를 연결해 주세요.', 404);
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
        if (!reviewToken || reviewToken.token !== token) reject('이 프레임에 대한 검수 권한이 만료됐습니다.', 409);
        const target = screenWork(reviewToken.frameId);
        if (reviewToken.digest !== target.draft?.digest || !currentApproval(target, reviewToken.frameId)) {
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
      const projects = listProjects();
      return respond(res, 200, { state, project, requestKey, policies: [...policies.values()],
        activeProject: id, projects });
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
    if (!isCurrent()) reject('화면 빌드가 바뀌었습니다. 페이지를 새로 열어 주세요.', 409);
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
        const policy = typeof body.policyId === 'string' ? policies.get(body.policyId) : undefined;
        if (!frame || !policy || body.digest !== policy.digest) reject('기존 정책의 현재 원문을 다시 확인해 주세요.', 409);
        if (!frame.policyIds.includes(policy.id) && !work.links?.some(link => link.id === policy.id)) {
          storeScreen(frameId, { ...work, links: [...(work.links ?? []), { ...policy, scenarios: [] }] });
        }
      } else if (url.pathname === '/api/draft') {
        if (!frame) reject('캔버스에서 정책을 작성할 화면을 선택해 주세요.', 409);
        let draft;
        try { draft = documentDraftFrom(body.input, project, frame, work.draft?.base); }
        catch (error) {
          if (!(error instanceof Error)) throw error;
          reject(error.message);
        }
        const next = withDraft(work, draft, frameId);
        if (next !== work) storeScreen(frameId, next);
      } else if (url.pathname === '/api/dialogue') {
        const intent = body.intent;
        if (intent !== 'propose' && intent !== 'chat') reject('정책 대화 유형을 확인해 주세요.');
        const propose = intent === 'propose';
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        if (text.length > 3500 || (!text && !propose) || (propose && !text && !work.history.length)) {
          reject('정책의 목적이나 수정할 내용을 입력해 주세요.');
        }
        if (!frame) reject('캔버스에서 정책을 작성할 화면을 선택해 주세요.', 409);
        const refIds = body.references ?? [];
        if (!Array.isArray(refIds) || refIds.length > 5 || new Set(refIds).size !== refIds.length) {
          reject('작업 대상과 참고 화면을 확인해 주세요.');
        }
        const refs = refIds.map((id: unknown) => {
          const reference = typeof id === 'string' && id !== frameId ? screens.get(id) : undefined;
          if (!reference) reject('작업 대상과 참고 화면을 확인해 주세요.');
          return reference;
        });
        const base = basePolicy(body.basePolicyId, frame, work);
        const documentOnly = Boolean(base) || frame.capture === true || frame.surface !== '일반 챗봇' ||
          work.draft?.manifest.interaction === documentInteraction;
        if (typeof body.model !== 'string' || body.model.length > 100) reject('Codex 모델을 선택해 주세요.');
        const user: Message = { role: 'user', text: text || '지금까지 합의한 정책으로 Gherkin 초안을 작성해 주세요.' };
        if (work.history.length >= 80) reject('이 화면의 대화가 40회에 도달했습니다.');
        const history = [...work.history, user];
        const catalog = catalogContext(frame, refs);
        const context = { references: refs.map(frameContext), catalog,
          basePolicy: base ? { ...base, markdown: base.markdown.slice(0, 12000) } : null };
        const result = await connector.collaborate(body.model, buildPrompt(history, intent, work.draft, frame, documentOnly, context), documentOnly);
        const reply = typeof result?.reply === 'string' ? result.reply.trim() : '';
        if ((!reply && !result?.proposal) || reply.length > 8000) reject('정책 답변 형식을 확인해 주세요.');
        const recommendation = result?.recommendedPolicyId;
        const recommendedPolicyId = typeof recommendation === 'string' && policies.has(recommendation) ? recommendation : null;
        const followUp = normalizeFollowUp(result?.followUp);
        const answer: Message = { ...(followUp ? { followUp } : {}), role: 'assistant', text: reply || '검토할 Gherkin 초안을 작성했습니다.', model: body.model, recommendedPolicyId,
          draftReady: result?.readyToDraft === true && !(propose && result.proposal) };
        let next = { ...work, history: [...history, answer] };
        if (propose && result?.proposal) {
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
        return respond(res, 200, { frame: prefix + '/frame?run=' + reviewToken.token, token: reviewToken.token, frameId });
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
  }
  function approvals() {
    const records = Object.entries(state.screens).flatMap(([frameId, work]) =>
      [work, work.active, ...(work.approvalHistory ?? [])].flatMap(record => {
        const draft = record?.draft;
        const approved = record?.approved;
        if (!draft || !approved || approved.digest !== draft.digest) return [];
        return [{ frameId, title: draft.title, source: draft.source, digest: draft.digest, at: approved.at,
          commit: draft.manifest.commit, artifact: draft.manifest.artifact, currentBuild: canApprove(record, frameId) }];
      }));
    return [...new Map(records.map(record => [record.digest + ':' + record.at, record])).values()]
      .sort((left, right) => right.at.localeCompare(left.at));
  }
  return { handle, approvals, isBusy: () => busy, commit: project?.canvas ? project.commit : null };
}
