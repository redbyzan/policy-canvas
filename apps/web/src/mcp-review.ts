import { App } from '@modelcontextprotocol/ext-apps';
import { z } from 'zod';
import type { PolicyDocument } from '../../../lib/policy-document.mjs';
import { renderPolicyDocument } from '../../../public/policy-document.js';
import { mountDevelopmentApproval } from './mcp-development-approval.js';

const dataSchema = z.object({
  project: z.object({ name: z.string() }),
  screen: z.object({ title: z.string() }),
  reviewUrl: z.string().regex(/^http:\/\/127\.0\.0\.1:\d{1,5}\/p\//),
  review: z.object({
    status: z.enum(['pending', 'approved', 'stale']),
    digest: z.string().regex(/^[a-f0-9]{64}$/),
    source: z.string(),
  }).nullable(),
  document: z.object({ title: z.string(), description: z.string(), sections: z.array(z.unknown()) }).nullish(),
});

const statusLabels = {
  pending: '승인 대기',
  approved: '승인됨',
  stale: '화면 버전 변경',
};

function mountReview() {
  const project = document.querySelector<HTMLElement>('#project')!;
  const title = document.querySelector<HTMLElement>('#screen')!;
  const status = document.querySelector<HTMLElement>('#status')!;
  const source = document.querySelector<HTMLDetailsElement>('#source')!;
  const contents = document.querySelector<HTMLElement>('#policy-contents')!;
  const link = document.querySelector<HTMLAnchorElement>('#canvas-link')!;
  const fallback = document.querySelector<HTMLElement>('#link-fallback')!;
  const app = new App({ name: 'Policy Canvas', version: '1.0.0' });

  app.ontoolresult = message => {
    const parsed = dataSchema.safeParse(message.structuredContent);
    if (!parsed.success) {
      status.textContent = '정책 검수 정보를 불러오지 못했습니다.';
      source.hidden = link.hidden = fallback.hidden = true;
      return;
    }
    const { project: projectInfo, screen, review, reviewUrl, document: policy } = parsed.data;
    project.textContent = projectInfo.name;
    title.textContent = screen.title;
    status.textContent = review ? statusLabels[review.status] : '아직 작성한 정책이 없습니다.';
    renderPolicyDocument(contents, (policy ?? null) as PolicyDocument | null, review?.source ?? '', 2);
    source.hidden = !review;
    fallback.textContent = reviewUrl;
    fallback.hidden = true;
    link.href = reviewUrl;
    link.hidden = false;
  };

  link.addEventListener('click', event => {
    event.preventDefault();
    void app.openLink({ url: link.href }).then(({ isError }) => {
      fallback.hidden = !isError;
    }).catch(() => { fallback.hidden = false; });
  });

  void app.connect().catch(() => { status.textContent = '정책 정보를 불러오지 못했습니다.'; });
}

if (document.querySelector('#development-approval')) mountDevelopmentApproval();
else mountReview();
