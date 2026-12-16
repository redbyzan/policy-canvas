import {
  mountDevelopmentApprovalView, mountDevelopmentRequestView, mountGitHubHandoffView, mountHandoffReviewView,
} from './canvas-react/canvas.js';
import { copyText, dialogueTarget, formatReviewTime, notice, policyTarget, projectUrl, request, ui, work } from './canvas-context.js';
import { activity, navigationState, workspaceState, type CanvasFrame } from './canvas-state.js';
import { mountDevelopmentInbox } from './development-inbox.js';
import { developmentBriefText, developmentRequestMessage } from './development-request-message.mjs';

import type { DevelopmentChannel, DevelopmentDecision, PolicyLinkEvent } from '../../../../lib/canvas-development.mjs';
import type { DevelopmentBrief, Workspace } from '../workspace.js';
import type { createPolicy } from './canvas-policy-panel.js';
import type { createReview } from './canvas-policy-review.js';
import type { createShell } from './canvas-workspace-view.js';
import type { createWorkflow } from './canvas-policy-workflow.js';

/** A request failure; the workspace client attaches the HTTP status. */
type RequestFailure = { message: string; status?: number };
type SentRequest = { id: string };
type RequestPreview = {
  brief: DevelopmentBrief & { repository: string | null };
  version: string; codexEnabled?: boolean; request?: SentRequest;
};
type DevelopmentRequestSession = {
  frameId: string; frame: CanvasFrame; digest: string | undefined;
  trigger: HTMLElement | null | undefined; openPolicy: (() => void) | undefined;
  approved: boolean; loading: boolean; channel: DevelopmentChannel;
  projectName: string; repository: string | null;
  brief?: RequestPreview['brief']; version?: string; codexEnabled?: boolean; projectId?: string;
  receipt?: SentRequest; sending?: boolean; error?: string; reviewLink?: string;
};
type HandoffPreview = {
  id: string; repository?: string; title?: string; gherkin: string; files?: string[];
  screen?: { title?: string; surface?: string }; build?: { commit?: string; artifact?: string };
  design?: { label?: string; version?: string }; review?: { at: string; observed?: string };
};
type HandoffResult = { number: number | string; commit?: string; url?: string; folderUrl?: string };
type HandoffSession = {
  frameId: string; digest: string | undefined; trigger: HTMLElement | null | undefined; sending: boolean;
  preview?: HandoffPreview; result?: HandoffResult;
};
type HandoffReviewSession = {
  frameId: string | undefined; digest: string; sending: boolean; observed: string; trigger: HTMLElement | null | undefined; token?: string;
};
type ApprovalEntry = { status: string; codexContinuationPending?: boolean };
type ApprovalSession = {
  inbox: string; decide: (action: 'open' | DevelopmentDecision, version?: string) => Promise<{ request: ApprovalEntry; brief: DevelopmentBrief & { repository?: string | null }; version: string }>;
  version?: string; awaiting?: boolean; busy?: boolean;
};

type DeliveryOptions = {
  policyCommands: Pick<ReturnType<typeof createPolicy>, 'approved'>;
  reviewCommands: Pick<ReturnType<typeof createReview>, 'setInlinePolicy'>;
  shellCommands: Pick<ReturnType<typeof createShell>, 'perform' | 'renderWork'>;
  workflowCommands: Pick<ReturnType<typeof createWorkflow>, 'workflowDraftLink'>;
};

// Ids are static markup, so lookups are non-optional.
const dialogAt = (id: string) => ui[id] as HTMLDialogElement;

export function createDelivery({ policyCommands, reviewCommands, shellCommands, workflowCommands }: DeliveryOptions) {
  let developmentRequestSession: DevelopmentRequestSession | undefined;
  let handoffSession: HandoffSession | undefined;
  let handoffReviewSession: HandoffReviewSession | undefined;
  let approvalSession: ApprovalSession | undefined;
  const developmentStatuses: Record<string, string> = {
    draft: '전송 전', sent: '수신함에 전송됨', queued: 'Codex 알림 등록됨', awaiting: '개발 승인 대기',
    approved: '개발 승인', completed: '개발 완료', declined: '반려', stale: '새 버전 필요',
  };
  const openDevelopmentInbox = mountDevelopmentInbox({ ui, request, projectUrl, statuses: developmentStatuses });
  const developmentDialog = dialogAt('development-request-dialog');
  const handoffDialog = dialogAt('handoff-dialog');
  const reviewDialog = dialogAt('handoff-review-dialog');
  const approvalDialog = dialogAt('development-approval');

  const requestView = mountDevelopmentRequestView(developmentDialog, {
    close: () => { if (!developmentRequestSession?.sending) developmentDialog.close(); },
    select(channel) {
      const session = developmentRequestSession;
      if (!session || session.sending) return;
      session.channel = channel;
      renderDevelopmentChannel(session);
    },
    policy: openRequestPolicy,
    send: () => { void sendDevelopmentRequest(); },
    copy: button => { void copyDevelopmentRequest(button); },
    download: downloadDevelopmentRequest,
    github: openGitHubHandoff,
  });
  const handoffView = mountGitHubHandoffView(handoffDialog, {
    close: () => { if (!handoffSession?.sending) handoffDialog.close(); },
    retry: retryHandoff,
    confirm: confirmHandoff,
  });
  const reviewView = mountHandoffReviewView(reviewDialog, {
    close: () => { if (!handoffReviewSession?.sending) reviewDialog.close(); },
    change(observed) {
      if (handoffReviewSession) handoffReviewSession.observed = observed;
      reviewView.set({ observed });
    },
    finish: finishHandoffReview,
  });
  // The existing policy reader mounts into these slots, including its native details listener.
  ui['handoff-gherkin'] = handoffDialog.querySelector<HTMLElement>('#handoff-gherkin')!;
  ui['handoff-review-gherkin'] = reviewDialog.querySelector<HTMLElement>('#handoff-review-gherkin')!;
  const approvalView = mountDevelopmentApprovalView(approvalDialog, decision => { void submitDevelopmentDecision(decision); });

  const requestCurrent = (session: DevelopmentRequestSession) => developmentDialog.open && developmentRequestSession === session;
  const handoffCurrent = (session: HandoffSession) => handoffDialog.open && handoffSession === session;
  const reviewCurrent = (session: HandoffReviewSession) => reviewDialog.open && handoffReviewSession === session;
  const approvalCurrent = (session: ApprovalSession) => approvalDialog.open && approvalSession === session;
  const approvalStatus = (entry: ApprovalEntry) => entry.codexContinuationPending
    ? '개발 승인 완료 · Codex 대화에 지시서를 전달합니다.' : developmentStatuses[entry.status] ?? entry.status;

  async function openDevelopmentApproval(requestId: string) {
    if (approvalDialog.open) return;
    const inbox = projectUrl('/?' + new URLSearchParams({ inbox: requestId }));
    const token = new URLSearchParams(location.hash.slice(1)).get('token');
    const session: ApprovalSession = approvalSession = {
      inbox, decide: (action, version) => request('/api/browser-development-decision', { requestId, token, action, version }),
    };
    approvalView.set({ inbox, status: '개발지시서를 불러오는 중입니다.', title: '', target: '', scope: undefined, awaiting: false, busy: false });
    approvalDialog.showModal();
    try {
      const { request: entry, brief, version } = await session.decide('open');
      if (!approvalCurrent(session)) return;
      session.version = version;
      session.awaiting = entry.status === 'awaiting';
      approvalView.set({
        title: brief.title, target: [brief.project.name, brief.repository, brief.build.commit].filter(Boolean).join(' · '),
        scope: developmentBriefText(brief), status: approvalStatus(entry), awaiting: session.awaiting,
      });
    } catch (error) {
      if (approvalCurrent(session)) approvalView.set({ status: (error as Error).message });
    }
  }

  async function submitDevelopmentDecision(decision: DevelopmentDecision) {
    const session = approvalSession;
    if (!session?.awaiting || session.busy || !approvalCurrent(session)) return;
    session.busy = true;
    approvalView.set({ busy: true });
    try {
      const result = await session.decide(decision, session.version);
      if (!approvalCurrent(session)) return;
      session.awaiting = false;
      approvalView.set({ status: approvalStatus(result.request), awaiting: false });
      approvalView.focusInbox();
    } catch (error) {
      if (approvalCurrent(session)) approvalView.set({ status: (error as Error).message });
    } finally {
      session.busy = false;
      if (approvalCurrent(session)) approvalView.set({ busy: false });
    }
  }

  function developmentStatus(status: string, error = false) {
    requestView.set({ status, error });
  }

  function renderDevelopmentChannel(session: DevelopmentRequestSession) {
    const { channel, brief, frame, digest, projectName, repository, approved, sending } = session;
    const github = channel === 'github';
    const file = channel === 'file';
    const hasGitHubPrototype = session.frameId === workspaceState.handoffFrameId;
    const receipt = channel === 'inbox' ? session.receipt : undefined;
    requestView.set({
      channel, sending: Boolean(sending),
      project: github ? repository || '저장소 연결 대기' : file ? '이 기기' : projectName + ' 수신함',
      repository: repository || '미연결', screen: brief?.screen.title ?? frame.title,
      build: (brief?.build.commit ?? frame.commit ?? frame.artifact ?? '').slice(0, 12) || '미확인',
      digest: digest || '아직 작성하지 않음',
      verification: github && hasGitHubPrototype ? '전달용 수동 확인 · 현재 버전 확인 후 포함' : '전달용 수동 확인 미포함',
      requirements: !approved ? '현재 정책 버전 승인' : github ?
        '비공개 GitHub 저장소 연결과 현재 버전의 전달용 수동 확인' :
        file ? '현재 승인 정책의 개발 요청 JSON' : '현재 승인본 · 수신함 접수 후 요청 상세에서 추적',
      policy: brief && { title: brief.title, source: brief.gherkin },
      policyLink: approved ? undefined : {
        label: session.openPolicy && !work(session.frameId).draft ? '정책 작성하기' : '정책 검토 열기',
        href: session.reviewLink ?? workflowCommands.workflowDraftLink(session.frameId),
      },
      canSend: Boolean(brief && channel === 'inbox' && !receipt),
      canGitHub: Boolean(brief && github), githubDisabled: !hasGitHubPrototype || !repository,
      canDownload: Boolean(brief && file),
      receipt: receipt && { id: receipt.id, href: projectUrl('/work?' + new URLSearchParams({ request: receipt.id })),
        note: session.codexEnabled ? '개발 승인 상태는 요청 상세에서 확인하세요.' : '같은 프로젝트에 연결된 코딩 에이전트에서 열 수 있습니다.' },
    });
    if (github && brief && !hasGitHubPrototype) developmentStatus('이 화면에는 GitHub 전달용 오프라인 프로토타입이 연결돼 있지 않습니다.');
    else if (github && brief && !repository) developmentStatus('프로젝트 설정에서 비공개 GitHub 저장소를 연결해 주세요.');
    else if (session.error) developmentStatus(session.error, true);
    else if (session.loading) developmentStatus('개발 요청을 불러오고 있습니다.');
    else developmentStatus('');
  }

  function showDevelopmentReceipt(session: DevelopmentRequestSession, receipt: SentRequest) {
    session.receipt = receipt;
    renderDevelopmentChannel(session);
    requestView.focusReceipt();
  }

  async function handleDevelopmentError(session: DevelopmentRequestSession, error: RequestFailure) {
    if (!requestCurrent(session)) return;
    session.loading = false;
    session.error = error.message;
    if (error.status !== 409) return renderDevelopmentChannel(session);
    session.approved = false;
    session.brief = undefined;
    const params = new URLSearchParams({ screen: session.frameId, panel: 'policy' });
    session.reviewLink = projectUrl('/?' + params);
    renderDevelopmentChannel(session);
    try {
      const { review } = await request<{ review?: { digest?: string } }>('/api/agent-review?' + new URLSearchParams({ screen: session.frameId }));
      if (!requestCurrent(session) || !review?.digest) return;
      params.set('draft', review.digest);
      session.digest = review.digest;
      session.reviewLink = projectUrl('/?' + params);
      renderDevelopmentChannel(session);
    } catch { /* The policy panel can resolve the latest version on navigation. */ }
  }

  async function openDevelopmentRequest(
    frameId: string | undefined, trigger: HTMLElement | null | undefined, { openPolicy }: { openPolicy?: () => void } = {},
  ) {
    const frame = frameId === undefined ? undefined : navigationState.frames.get(frameId);
    if (frameId === undefined || !frame || developmentDialog.open) return;
    const digest = work(frameId).draft?.digest;
    const approved = Boolean(policyCommands.approved(frameId));
    const session: DevelopmentRequestSession = developmentRequestSession = {
      frameId, frame, digest, trigger, openPolicy, approved, loading: approved, channel: 'inbox',
      projectName: (ui['project-select'] as HTMLSelectElement).selectedOptions[0]?.textContent ?? workspaceState.project?.name ?? '프로젝트',
      repository: ui['project-repository']!.title || null,
    };
    renderDevelopmentChannel(session);
    developmentDialog.showModal();
    if (!approved) return;
    try {
      const { brief, version, codexEnabled, request: sent } = await request<RequestPreview>('/api/development-request-preview', { frameId, digest });
      if (!requestCurrent(session)) return;
      Object.assign(session, { brief, version, codexEnabled, projectId: brief.project.id,
        projectName: brief.project.name, repository: brief.repository, loading: false });
      if (sent) showDevelopmentReceipt(session, sent);
      else renderDevelopmentChannel(session);
    } catch (error) { await handleDevelopmentError(session, error as RequestFailure); }
  }

  function openRequestPolicy(event: PolicyLinkEvent) {
    const session = developmentRequestSession;
    if (!session?.openPolicy || session.reviewLink || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    session.trigger = undefined;
    developmentDialog.close();
    session.openPolicy();
  }

  async function sendDevelopmentRequest() {
    const session = developmentRequestSession;
    if (!session?.version || session.sending || session.receipt || session.channel !== 'inbox' || !requestCurrent(session)) return;
    const { frameId, digest, version } = session;
    session.sending = true;
    requestView.set({ sending: true, status: '프로젝트 수신함에 보내고 있습니다.', error: false });
    try {
      const result = await request<{ state: Workspace; request: SentRequest }>('/api/development-request-send', { frameId, digest, version });
      workspaceState.state = result.state;
      if (requestCurrent(session)) showDevelopmentReceipt(session, result.request);
      shellCommands.renderWork();
    } catch (error) {
      await handleDevelopmentError(session, error as RequestFailure);
    } finally {
      session.sending = false;
      if (requestCurrent(session)) requestView.set({ sending: false });
    }
  }

  async function copyDevelopmentRequest(button: HTMLButtonElement) {
    const session = developmentRequestSession;
    if (!session?.receipt) return;
    const prompt = developmentRequestMessage({ projectId: session.projectId!, requestId: session.receipt.id });
    try {
      await copyText(prompt, button);
      if (requestCurrent(session)) developmentStatus('에이전트에 붙여넣을 문구를 복사했습니다.');
    } catch {
      if (requestCurrent(session)) developmentStatus('문구를 복사하지 못했습니다. 개발지시서 ID를 복사해 주세요.', true);
    }
  }

  function downloadDevelopmentRequest() {
    const session = developmentRequestSession;
    if (!session?.brief || session.sending || session.channel !== 'file') return;
    const { frameId, digest } = session;
    void shellCommands.perform('', async () => {
      try {
        const output = await request<unknown>('/api/export-request', { digest, frameId });
        if (!requestCurrent(session)) return;
        const url = URL.createObjectURL(new Blob([JSON.stringify(output, null, 2) + '\n'], { type: 'application/json' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = 'development-request-' + frameId + '-' + digest!.slice(0, 8) + '.json';
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        developmentStatus(link.download + ' 다운로드를 시작했습니다. 외부 수신 상태는 확인할 수 없습니다.');
      } catch (error) { await handleDevelopmentError(session, error as RequestFailure); }
    });
  }

  function trustedGitHubUrl(value: unknown) {
    if (typeof value !== 'string' || !value) return;
    try {
      const url = new URL(value, location.href);
      if (url.protocol === 'https:' && url.hostname === 'github.com') return url.href;
    } catch { /* Non-URL results are shown as text. */ }
  }

  function openGitHubHandoff() {
    const target = developmentRequestSession;
    if (!target?.brief || target.frameId !== workspaceState.handoffFrameId || !target.repository || activity.busy) return;
    if (!policyCommands.approved(target.frameId) || target.digest !== work(target.frameId).draft?.digest) {
      void handleDevelopmentError(target, { status: 409, message: '변경된 정책 버전을 다시 확인해 주세요.' });
      return;
    }
    const { frameId, digest, trigger } = target;
    const session: HandoffSession = handoffSession = { frameId, digest, trigger, sending: false };
    developmentDialog.close();
    handoffView.set({ preview: undefined, result: undefined, retry: false, sending: false, status: '', error: false });
    handoffDialog.showModal();
    handoffDialog.querySelector<HTMLElement>('#handoff-cancel')!.focus({ preventScroll: true });
    loadHandoffPreview(session);
  }

  function loadHandoffPreview(session: HandoffSession) {
    handoffView.set({ status: '개발 요청 내용을 확인하고 있습니다.', error: false, retry: false });
    void shellCommands.perform('', async () => {
      try {
        const preview = await request<HandoffPreview>('/api/handoff-preview', { frameId: session.frameId, digest: session.digest });
        if (!handoffCurrent(session)) return;
        session.preview = preview;
        handoffView.set({
          status: '',
          preview: {
            repository: preview.repository ?? '',
            screen: [preview.screen?.title, preview.screen?.surface].filter(Boolean).join(' · '),
            build: [preview.build?.commit?.slice(0, 9), preview.build?.artifact].filter(Boolean).join(' · '),
            design: preview.design ? [preview.design.label, preview.design.version].filter(Boolean).join(' · ') : '연결된 디자인 시스템 없음',
            review: preview.review ? ['포함', formatReviewTime(preview.review.at), preview.review.observed].filter(Boolean).join(' · ') : '미포함',
            title: preview.title ?? '', files: preview.files ?? [],
          },
        });
        reviewCommands.setInlinePolicy('handoff-gherkin', preview.gherkin);
      } catch (error) {
        if (handoffCurrent(session)) handoffView.set({ status: (error as Error).message || '개발 요청 미리보기를 불러오지 못했습니다.', error: true, retry: true });
      }
    });
  }

  function retryHandoff() {
    if (handoffSession && !handoffSession.preview && !activity.busy) loadHandoffPreview(handoffSession);
  }

  function confirmHandoff() {
    const session = handoffSession;
    if (!session || activity.busy) return;
    if (session.result) return handoffDialog.close();
    const { preview } = session;
    if (!preview || session.sending) return;
    session.sending = true;
    handoffView.set({ sending: true, status: '개발 요청을 보내고 있습니다.', error: false, retry: false });
    void shellCommands.perform('', async () => {
      try {
        const result = await request<HandoffResult>('/api/handoff-submit', { frameId: session.frameId, digest: session.digest, id: preview.id });
        if (!handoffCurrent(session)) return;
        session.result = result;
        const entries: [string, string | undefined][] = [['이슈 보기', result.url], ['폴더 보기', result.folderUrl]];
        const links = entries.flatMap(([label, value]) => {
          if (!value) return [];
          const href = trustedGitHubUrl(value);
          return [{ label: href ? label : label + ' · ' + value, href }];
        });
        handoffView.set({ status: '', result: { number: result.number, commit: result.commit && String(result.commit).slice(0, 9),
          links, tracking: projectUrl('/work#requests') } });
        notice('개발 요청 #' + result.number + '을 보냈습니다.');
      } catch (error) {
        if (!handoffCurrent(session)) return;
        if ((error as RequestFailure).status === 409) {
          session.preview = undefined;
          handoffView.set({ preview: undefined, retry: true });
        }
        handoffView.set({ status: (error as Error).message || '개발 요청을 보내지 못했습니다.', error: true });
      } finally {
        session.sending = false;
        if (handoffCurrent(session)) handoffView.set({ sending: false });
      }
    });
  }

  function reviewFrameSource(frame: unknown) {
    return typeof frame === 'string' && /^\/[^/\\]/.test(frame) && !/\s/.test(frame) ? frame : '';
  }

  function openHandoffReview(trigger: HTMLElement | null | undefined) {
    const frameId = navigationState.selected;
    const record = work(frameId);
    const digest = record.draft?.digest;
    if (activity.busy || !digest || !policyCommands.approved(frameId) || reviewDialog.open) return;
    const session: HandoffReviewSession = handoffReviewSession = { frameId, digest, sending: false, observed: '', trigger };
    reviewCommands.setInlinePolicy('handoff-review-gherkin', record.draft?.source);
    reviewView.set({ source: '', observed: '', ready: false, sending: false, status: '검수할 화면을 준비하고 있습니다.', error: false });
    reviewDialog.showModal();
    reviewDialog.querySelector<HTMLElement>('#handoff-review-observed')!.focus({ preventScroll: true });
    void shellCommands.perform('', async () => {
      try {
        const started = await request<{ frame?: unknown; token?: string }>('/api/handoff-review-start', { frameId, digest });
        if (!reviewCurrent(session)) return;
        const source = reviewFrameSource(started.frame);
        if (!source) return reviewView.set({ status: '검수할 화면을 찾지 못했습니다.', error: true });
        session.token = started.token;
        reviewView.set({ source, ready: Boolean(session.token), status: '프로토타입의 동작을 확인하고 확인한 결과를 적어 주세요.' });
      } catch (error) {
        if (reviewCurrent(session)) reviewView.set({ status: (error as Error).message || '검수할 화면을 열지 못했습니다.', error: true });
      }
    });
  }

  function finishHandoffReview() {
    const session = handoffReviewSession;
    const observed = session?.observed.trim();
    if (!session?.token || session.sending || activity.busy || !observed || observed.length > 400) return;
    session.sending = true;
    reviewView.set({ sending: true, status: '전달용 수동 확인을 저장하고 있습니다.', error: false });
    void shellCommands.perform('', async () => {
      try {
        workspaceState.state = await request<Workspace>('/api/handoff-review-finish',
          { frameId: session.frameId, digest: session.digest, token: session.token, observed });
        if (!reviewCurrent(session)) return;
        notice('전달용 프로토타입 수동 확인을 기록했습니다.');
        reviewDialog.close();
      } catch (error) {
        if (reviewCurrent(session)) reviewView.set({ status: (error as Error).message || '검수 기록을 저장하지 못했습니다.', error: true });
      } finally {
        session.sending = false;
        if (reviewCurrent(session)) reviewView.set({ sending: false });
      }
    });
  }

  function mount() {
    ui['send-development-request']!.addEventListener('click', event => openDevelopmentRequest(policyTarget(), event.currentTarget as HTMLElement));
    ui['ai-send-development-request']!.addEventListener('click', event => openDevelopmentRequest(dialogueTarget(), event.currentTarget as HTMLElement));

    developmentDialog.addEventListener('cancel', event => { if (developmentRequestSession?.sending) event.preventDefault(); });
    handoffDialog.addEventListener('cancel', event => { if (handoffSession?.sending) event.preventDefault(); });
    reviewDialog.addEventListener('cancel', event => { if (handoffReviewSession?.sending) event.preventDefault(); });

    developmentDialog.addEventListener('close', () => {
      if (developmentDialog.open) return;
      const trigger = developmentRequestSession?.trigger;
      developmentRequestSession = undefined;
      if (!handoffDialog.open) trigger?.focus({ preventScroll: true });
    });
    handoffDialog.addEventListener('close', () => {
      if (handoffDialog.open) return;
      const trigger = handoffSession?.trigger;
      handoffSession = undefined;
      reviewCommands.setInlinePolicy('handoff-gherkin');
      handoffView.set({ preview: undefined, result: undefined, retry: false, sending: false, status: '', error: false });
      (trigger?.isConnected ? trigger : ui['send-development-request']!).focus({ preventScroll: true });
    });
    reviewDialog.addEventListener('close', () => {
      if (reviewDialog.open) return;
      const trigger = handoffReviewSession?.trigger;
      handoffReviewSession = undefined;
      reviewCommands.setInlinePolicy('handoff-review-gherkin');
      reviewView.set({ source: '', observed: '', ready: false, sending: false, status: '', error: false });
      (trigger?.isConnected ? trigger : ui['tab-prototype']!).focus({ preventScroll: true });
    });
    approvalDialog.addEventListener('close', () => {
      if (approvalDialog.open) return;
      const session = approvalSession;
      approvalSession = undefined;
      if (session) location.replace(session.inbox);
    });
  }

  return { developmentStatuses, mount, openDevelopmentApproval, openDevelopmentInbox, openDevelopmentRequest, openHandoffReview };
}
