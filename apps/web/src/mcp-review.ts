import { App } from '@modelcontextprotocol/ext-apps';
import { z } from 'zod';
import type { PolicyDocument } from '../../../lib/policy-document.mjs';
import { renderPolicyDocument } from '../../../public/policy-document.js';
import { mountDevelopmentApproval } from './mcp-development-approval.js';

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const reviewUrl = z.string().regex(/^http:\/\/127\.0\.0\.1:\d{1,5}\/p\//);
const dataSchema = z.object({
  project: z.object({ id: z.string(), name: z.string() }),
  screen: z.object({ id: z.string(), title: z.string(), artifact: digest.optional() }),
  reviewUrl,
  review: z.object({
    status: z.enum(['pending', 'approved', 'declined', 'stale']),
    digest,
    source: z.string(),
  }).nullable(),
  document: z.object({ title: z.string(), description: z.string(), sections: z.array(z.unknown()) }).nullish(),
});
const approvalCardSchema = z.object({ token: digest, digest });
const approvalOutcomeSchema = z.object({
  status: z.enum(['pending', 'approved', 'declined', 'stale', 'changed', 'missing']),
  confirmation: z.string().optional(),
  reviewUrl,
});
const dimensions = { width: z.number().int().positive().max(8000), height: z.number().int().positive().max(8000) };
const previewSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('image'), src: z.string().regex(/^data:image\/(?:png|webp|jpeg);base64,[a-z0-9+/=]+$/i), ...dimensions }),
  z.object({ kind: z.literal('html'), html: z.string(), ...dimensions }),
]);

const statusLabels = {
  pending: '승인 대기',
  approved: '승인됨',
  declined: '거절됨',
  stale: '화면 버전 변경',
};
const approvalLabels = {
  ...statusLabels,
  changed: '정책이 변경됐습니다. 캔버스에서 최신 버전을 검토해 주세요.',
  missing: '정책 초안을 찾지 못했습니다.',
};

function staticScreenImage(html: string, width: number, height: number) {
  const content = new DOMParser().parseFromString(html, 'text/html');
  const declaredScheme = content.querySelector('meta[name="color-scheme"]')?.getAttribute('content') ?? '';
  for (const node of content.querySelectorAll('script, iframe, object, embed, base, meta, link')) node.remove();
  const namespace = 'http://www.w3.org/2000/svg';
  const image = document.implementation.createDocument(namespace, 'svg');
  const svg = image.documentElement;
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  // Use the embedded page's canvas color rather than the host chat's background.
  const styles = image.createElementNS(namespace, 'style');
  styles.textContent = 'svg{color-scheme:' + (/^(?:light|dark)(?: (?:light|dark))?$/.test(declaredScheme) ? declaredScheme : 'light') + '}';
  const background = image.createElementNS(namespace, 'rect');
  background.setAttribute('width', '100%');
  background.setAttribute('height', '100%');
  background.setAttribute('fill', 'Canvas');
  const frame = image.createElementNS(namespace, 'foreignObject');
  frame.setAttribute('width', '100%');
  frame.setAttribute('height', '100%');
  frame.append(image.importNode(content.documentElement, true));
  svg.append(styles, background, frame);
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
}

function mountReview() {
  const project = document.querySelector<HTMLElement>('#project')!;
  const title = document.querySelector<HTMLElement>('#screen')!;
  const status = document.querySelector<HTMLElement>('#status')!;
  const source = document.querySelector<HTMLDetailsElement>('#source')!;
  const contents = document.querySelector<HTMLElement>('#policy-contents')!;
  const canvasActions = document.querySelector<HTMLElement>('#canvas-actions')!;
  const link = document.querySelector<HTMLAnchorElement>('#canvas-link')!;
  const linkStatus = document.querySelector<HTMLElement>('#canvas-link-status')!;
  const fallback = document.querySelector<HTMLInputElement>('#link-fallback')!;
  const copyLink = document.querySelector<HTMLButtonElement>('#copy-canvas-link')!;
  const approval = document.querySelector<HTMLElement>('#policy-approval')!;
  const version = document.querySelector<HTMLElement>('#approval-version')!;
  const gherkin = document.querySelector<HTMLElement>('#approval-gherkin')!;
  const approve = document.querySelector<HTMLButtonElement>('#approve-policy')!;
  const decline = document.querySelector<HTMLButtonElement>('#decline-policy')!;
  const preview = document.querySelector<HTMLElement>('#screen-preview')!;
  const previewStatus = document.querySelector<HTMLElement>('#preview-status')!;
  const previewImage = document.querySelector<HTMLImageElement>('#preview-image')!;
  const app = new App({ name: 'Policy Canvas', version: '1.0.0' });
  let pending: { token: string; projectId: string; screenId: string; digest: string } | undefined;
  let previewRequest = 0;
  let openingCanvas = false;

  function showLinkStatus(message: string) {
    linkStatus.textContent = message;
    linkStatus.hidden = !message;
  }

  function displayLink(url: string) {
    if (link.getAttribute('href') === url && !canvasActions.hidden) return;
    fallback.value = url;
    fallback.hidden = true;
    showLinkStatus('');
    link.href = url;
    canvasActions.hidden = false;
  }

  function showOutcome(outcome: z.infer<typeof approvalOutcomeSchema>) {
    status.textContent = outcome.confirmation ?? approvalLabels[outcome.status];
    displayLink(outcome.reviewUrl);
    if (outcome.status !== 'pending') {
      pending = undefined;
      approve.disabled = decline.disabled = true;
    }
  }

  async function loadPreview(projectId: string, screenId: string, artifact: string, screenTitle: string) {
    const request = ++previewRequest;
    preview.hidden = false;
    previewStatus.hidden = false;
    previewStatus.textContent = '화면을 불러오는 중입니다.';
    try {
      const result = await app.callServerTool({ name: 'policy_canvas_screen_preview', arguments: { projectId, screenId, artifact } });
      if (request !== previewRequest) return;
      const parsed = previewSchema.safeParse(result._meta?.screenPreview);
      if (result.isError || !parsed.success) throw new Error('미리보기 없음');
      const { width, height } = parsed.data;
      previewImage.width = width;
      previewImage.height = height;
      previewImage.alt = screenTitle + ' 화면';
      previewImage.src = parsed.data.kind === 'image' ? parsed.data.src : staticScreenImage(parsed.data.html, width, height);
      await previewImage.decode();
      if (request !== previewRequest) return;
      previewImage.hidden = false;
      previewStatus.hidden = true;
    } catch {
      if (request === previewRequest) previewStatus.textContent = '미리보기를 불러오지 못했습니다. 캔버스에서 화면을 열어 확인해 주세요.';
    }
  }

  app.ontoolresult = message => {
    pending = undefined;
    previewRequest++;
    preview.hidden = previewImage.hidden = true;
    previewImage.removeAttribute('src');
    approval.hidden = true;
    approve.disabled = decline.disabled = true;
    const outcome = approvalOutcomeSchema.safeParse(message.structuredContent);
    const parsed = dataSchema.safeParse(message.structuredContent);
    if (!parsed.success) {
      if (outcome.success) {
        source.hidden = true;
        showOutcome(outcome.data);
        return;
      }
      status.textContent = message.content?.find(item => item.type === 'text')?.text ?? '정책 검수 정보를 불러오지 못했습니다.';
      source.hidden = canvasActions.hidden = fallback.hidden = true;
      showLinkStatus('');
      return;
    }
    const { project: projectInfo, screen, review, reviewUrl, document: policy } = parsed.data;
    project.textContent = projectInfo.name;
    title.textContent = screen.title;
    status.textContent = review ? statusLabels[review.status] : '아직 작성한 정책이 없습니다.';
    renderPolicyDocument(contents, (policy ?? null) as PolicyDocument | null, review?.source ?? '', 2);
    source.hidden = !review;
    approval.hidden = !review;
    version.textContent = review ? '검토 버전 ' + review.digest : '';
    gherkin.textContent = review?.source ?? '';
    displayLink(reviewUrl);
    if (screen.artifact) void loadPreview(projectInfo.id, screen.id, screen.artifact, screen.title);

    const card = approvalCardSchema.safeParse(message._meta?.policyApproval);
    if (card.success && review?.status === 'pending' && card.data.digest === review.digest) {
      pending = { token: card.data.token, projectId: projectInfo.id, screenId: screen.id, digest: review.digest };
      if (outcome.success && outcome.data.confirmation) status.textContent = outcome.data.confirmation;
      approve.disabled = decline.disabled = false;
    }
  };

  async function decide(event: MouseEvent, decision: 'approved' | 'declined') {
    if (!event.isTrusted || !pending || approve.disabled) return;
    const { token } = pending;
    pending = undefined;
    approve.disabled = decline.disabled = true;
    status.textContent = '검토 결정을 저장하고 있습니다.';
    try {
      const response = await app.callServerTool({ name: 'policy_canvas_save_policy_approval', arguments: { token, decision } });
      const outcome = approvalOutcomeSchema.safeParse(response.structuredContent);
      if (response.isError || !outcome.success) {
        throw new Error(response.content?.find(item => item.type === 'text')?.text ?? '저장 결과를 확인하지 못했습니다.');
      }
      showOutcome(outcome.data);
    } catch (error) {
      status.textContent = (error instanceof Error ? error.message : '검토 상태를 확인하지 못했습니다.') +
        ' 검토 카드를 다시 열거나 캔버스에서 상태를 확인해 주세요.';
    }
  }

  async function refreshDecision() {
    const target = pending;
    if (!target || document.visibilityState !== 'visible') return;
    const { projectId, screenId, digest } = target;
    try {
      const result = await app.callServerTool({ name: 'policy_canvas_review_status', arguments: { projectId, screenId, digest } });
      const outcome = approvalOutcomeSchema.safeParse(result.structuredContent);
      if (pending === target && outcome.success && outcome.data.status !== 'pending') showOutcome(outcome.data);
    } catch { /* The next user decision still checks the exact version on the server. */ }
  }

  window.addEventListener('focus', () => { void refreshDecision(); });
  approve.addEventListener('click', event => { void decide(event, 'approved'); });
  decline.addEventListener('click', event => { void decide(event, 'declined'); });

  async function openCanvas(event: MouseEvent) {
    event.preventDefault();
    if (!event.isTrusted || openingCanvas || canvasActions.hidden) return;
    const url = new URL(link.href);
    const projectId = /^\/p\/([a-z0-9-]+)\/$/.exec(url.pathname)?.[1];
    const screenId = url.searchParams.get('screen');
    openingCanvas = true;
    showLinkStatus('캔버스를 여는 중입니다.');
    try {
      if (projectId && screenId) {
        const result = await app.callServerTool({ name: 'policy_canvas_open_review',
          arguments: { projectId, screenId, digest: url.searchParams.get('draft') ?? undefined } }, { timeout: 7000 }).catch(() => undefined);
        if (result?.structuredContent?.opened === true) {
          showLinkStatus('');
          return;
        }
      }
      const opened = await app.openLink({ url: url.href }, { timeout: 2000 }).catch(() => undefined);
      fallback.hidden = false;
      showLinkStatus(opened && !opened.isError
        ? '브라우저가 열리지 않으면 주소를 복사해 열어 주세요.'
        : '브라우저를 열 수 없습니다. 주소를 복사해 열어 주세요.');
    } finally {
      openingCanvas = false;
    }
  }

  link.addEventListener('click', event => { void openCanvas(event); });
  copyLink.addEventListener('click', async event => {
    if (!event.isTrusted || !fallback.value) return;
    try {
      await navigator.clipboard.writeText(fallback.value);
      showLinkStatus('검토 주소를 복사했습니다.');
    } catch {
      fallback.hidden = false;
      fallback.focus();
      fallback.select();
      showLinkStatus('검토 주소를 선택했습니다. 복사해서 브라우저에 붙여 넣으세요.');
    }
  });

  void app.connect().catch(() => { status.textContent = '정책 정보를 불러오지 못했습니다.'; });
}

if (document.querySelector('#development-approval')) mountDevelopmentApproval();
else mountReview();
