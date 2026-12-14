import { App } from '@modelcontextprotocol/ext-apps';
import { z } from 'zod';

const approvalSchema = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/),
  requestId: z.string().regex(/^dev-[a-f0-9]{32}$/),
  scopeText: z.string().optional(),
  scopeTitle: z.string().optional(),
  brief: z.object({
    title: z.string(), gherkin: z.string(), repository: z.string().nullable(),
    project: z.object({ id: z.string(), name: z.string() }), build: z.object({ commit: z.string() }),
  }),
});

export function mountDevelopmentApproval() {
  const app = new App({ name: 'Policy Canvas Development Approval', version: '1.0.0' });
  const title = document.querySelector<HTMLElement>('#title')!;
  const status = document.querySelector<HTMLElement>('#approval-status')!;
  const section = document.querySelector<HTMLElement>('#brief')!;
  const actions = document.querySelector<HTMLElement>('#actions')!;
  const approve = document.querySelector<HTMLButtonElement>('#approve')!;
  const decline = document.querySelector<HTMLButtonElement>('#decline')!;
  let target: z.infer<typeof approvalSchema> | undefined;

  app.ontoolresult = message => {
    const pending = approvalSchema.safeParse(message._meta?.developmentApproval);
    if (!pending.success) {
      section.hidden = true;
      const decision = message.structuredContent?.status;
      status.textContent = decision === 'approved' ? '개발 승인이 기록됐습니다.' :
        decision === 'declined' ? '반려가 기록됐습니다.' : '개발 승인 정보를 불러오지 못했습니다.';
      return;
    }
    target = pending.data;
    title.textContent = target.brief.title;
    document.querySelector('#project')!.textContent = target.brief.project.name;
    document.querySelector('#repository')!.textContent = target.brief.repository ?? '로컬 프로젝트';
    document.querySelector('#commit')!.textContent = target.brief.build.commit;
    document.querySelector('#scope-title')!.textContent = target.scopeTitle ?? '승인된 정책 원문';
    document.querySelector('#gherkin')!.textContent = target.scopeText ?? target.brief.gherkin;
    status.textContent = '이 버전의 개발을 승인하시겠습니까?';
    section.hidden = false;
  };

  async function decide(event: MouseEvent, decision: 'approved' | 'declined') {
    if (!event.isTrusted || !target || approve.disabled) return;
    const current = target;
    approve.disabled = decline.disabled = true;
    status.textContent = '개발 승인 결정을 저장하고 있습니다.';
    try {
      const response = await app.callServerTool({ name: 'policy_canvas_save_development_decision',
        arguments: { token: current.token, decision } });
      if (response.isError || response.structuredContent?.status !== decision) {
        const error = response.content?.find(item => item.type === 'text')?.text;
        throw new Error(error ?? '결정을 저장하지 못했습니다. 다시 시도해 주세요.');
      }
      actions.hidden = true;
      status.textContent = decision === 'approved' ? '개발 승인을 기록했습니다.' : '반려를 기록했습니다.';
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : '결정을 저장하지 못했습니다. 다시 시도해 주세요.';
      approve.disabled = decline.disabled = false;
      return;
    }
    if (decision === 'approved') {
      const message = 'Policy Canvas 개발 승인 카드에서 지시서 ' + current.requestId + '를 승인했습니다. ' +
        '프로젝트 ' + current.brief.project.id + '에서 승인된 지시서를 조회하고 해당 버전의 요청을 진행해 주세요.';
      try {
        const sent = await app.sendMessage({ role: 'user', content: [{ type: 'text', text: message }] });
        if (sent.isError) throw new Error();
      } catch {
        status.textContent = '개발 승인을 기록했습니다. 대화에서 이 지시서 ID로 개발을 시작할 수 있습니다.';
      }
    }
  }

  approve.addEventListener('click', event => { void decide(event, 'approved'); });
  decline.addEventListener('click', event => { void decide(event, 'declined'); });
  void app.connect().catch(() => { status.textContent = '개발 승인 카드에 연결하지 못했습니다.'; });
}
