import { isWorkbenchApproved as approved, mountBatchWorkView, workbenchPolicyStatus as policyStatus } from './canvas-react/canvas.js';
import type {
  BatchFrame, BatchKind, WorkbenchDiscussion, WorkbenchPolicy, WorkbenchPreview, WorkbenchReceipt, WorkbenchStage,
} from '../../../../lib/canvas-batch.mjs';
import { copyText, projectUrl, request, ui } from './canvas-context.js';
import { conversationState, workspaceState } from './canvas-state.js';
import type { Workspace } from '../workspace.js';
import type { createComposer } from './canvas-composer.js';

type Session = {
  frames: BatchFrame[];
  ids: string[];
  stage: WorkbenchStage;
  trigger?: HTMLElement | null;
  busy?: boolean;
  policy?: WorkbenchPolicy | null;
  stale?: boolean;
  discussion?: WorkbenchDiscussion | null;
  preview?: WorkbenchPreview;
  receipt?: WorkbenchReceipt | null;
  scenarioDigest?: string;
};
type PolicyReply = { policy: WorkbenchPolicy | null; stale: boolean; discussion?: WorkbenchDiscussion | null; state: Workspace; question?: unknown };

const stageHeadings: Record<WorkbenchStage, string> = {
  story: 'batch-work-discussion-title', policy: 'batch-work-policy-heading', request: 'batch-work-request-heading',
};
const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);

export function createBatchWork(composer: Pick<ReturnType<typeof createComposer>, 'chooseModel' | 'loadModels' | 'modelOptions'>) {
  const dialog = ui['batch-work-dialog'] as HTMLDialogElement;
  const compact = matchMedia('(max-width: 720px)');
  let current: Session | undefined;
  const active = (session: Session) => current === session && dialog.open;

  const view = mountBatchWorkView(dialog, {
    close: () => { if (!current?.busy) dialog.close(); },
    stage(stage) { if (current && !current.busy && current.stage !== stage) openStage(current, stage); },
    submit,
    chooseModel(id) {
      composer.chooseModel(id);
      renderModels();
    },
    refreshModels: () => { void refreshModels(); },
    refine: () => view.focus('batch-work-requirement'),
    draft,
    policy() {
      if (!current) return;
      openStage(current, current.stage === 'request' && current.policy ? 'policy' : 'story');
      if (current.stage === 'story') view.focus('batch-work-requirement');
    },
    approve,
    request: () => { if (current) openStage(current, 'request'); },
    send,
    async copy(button) {
      const session = current;
      if (!session?.policy) return;
      try {
        await copyText(session.policy.source, button);
        if (active(session)) status('정책 원문을 복사했습니다.');
      } catch {
        if (active(session)) status('원문 복사에 실패했습니다. 원문을 선택해 복사해 주세요.', true);
      }
    },
  });

  function status(message: string, error = false) {
    view.set({ status: message, statusError: error });
  }

  function renderModels() {
    const { models, model, status } = composer.modelOptions();
    view.set({ models, model, modelStatus: status });
  }

  async function refreshModels() {
    if (view.get().modelsRefreshing) return;
    view.set({ modelsRefreshing: true });
    try {
      await composer.loadModels(true);
      renderModels();
    } catch (error) {
      view.set({ modelStatus: errorMessage(error) });
    } finally {
      view.set({ modelsRefreshing: false });
    }
  }

  function sameStory(policy: WorkbenchPolicy | null | undefined, proposal: WorkbenchDiscussion['proposal']) {
    return Boolean(policy && proposal && JSON.stringify(policy.story) === JSON.stringify(proposal.story) &&
      JSON.stringify(policy.journey) === JSON.stringify(proposal.journey));
  }

  function titlesOf(session: Session): Record<string, string> {
    return Object.fromEntries(session.frames.map(frame => [frame.id, frame.title]));
  }

  function render(session: Session) {
    view.set({
      stage: session.stage, busy: Boolean(session.busy), policy: session.policy, stale: Boolean(session.stale),
      discussion: session.discussion, preview: session.preview,
      receiptHref: session.receipt ? projectUrl('/work?' + new URLSearchParams({ request: session.receipt.id })) : undefined,
    });
  }

  function showDiscussion(session: Session, discussion: WorkbenchDiscussion | null | undefined) {
    session.discussion = discussion;
    render(session);
    view.scrollHistoryToEnd();
  }

  function showPolicy(session: Session, policy: WorkbenchPolicy | null, stale = false) {
    session.policy = policy;
    session.stale = stale;
    render(session);
  }

  async function showScenarios(session: Session) {
    const policy = session.policy;
    if (!policy || session.scenarioDigest === policy.digest) return;
    view.set({ scenarios: { text: '검증 기준을 불러오는 중입니다.' } });
    session.scenarioDigest = policy.digest;
    const fallback = { text: '아래 Gherkin 원문에서 검증 기준을 확인하세요.' };
    try {
      const { document: parsed } = await request<{ document?: import('../../../../lib/policy-document.mjs').PolicyDocument }>(
        '/api/policy-document', { source: policy.source });
      if (!active(session) || session.policy?.digest !== policy.digest) return;
      if (parsed?.sections?.length) {
        view.set({ scenarios: { document: parsed, source: policy.source } });
        return;
      }
      view.set({ scenarios: fallback });
    } catch {
      if (!active(session) || session.policy?.digest !== policy.digest) return;
      session.scenarioDigest = undefined;
      view.set({ scenarios: fallback });
    }
    view.set({ sourceOpen: true });
  }

  async function run(session: Session | undefined, message: string, action: () => Promise<void>) {
    if (!session || session.busy || !active(session)) return;
    session.busy = true;
    status(message);
    render(session);
    try { await action(); }
    catch (error) { if (active(session)) status(errorMessage(error), true); }
    finally {
      session.busy = false;
      if (active(session)) render(session);
    }
  }

  async function previewRequest(session: Session) {
    session.preview = session.receipt = undefined;
    render(session);
    const policy = session.policy;
    if (!policy || !approved(session)) {
      view.set({ guidance: policy
        ? '이 공통 정책을 검토하고 승인하면 개발 요청을 보낼 수 있습니다.'
        : '선택한 화면의 공통 정책을 작성하고 승인하면 개발 요청을 보낼 수 있습니다.' });
      status('');
      return;
    }
    view.set({ guidance: '' });
    const result = await request<WorkbenchPreview>('/api/development-request-preview', {
      frameIds: session.ids, digest: policy.digest,
    });
    if (!active(session)) return;
    session.preview = result;
    session.receipt = result.request;
    status(result.request ? '이 버전의 묶음 개발 요청 한 건이 이미 전송됐습니다.' : '');
    view.set({ guidance: '선택한 화면 ' + session.ids.length + '개의 작업을 한 건으로 검토합니다.' });
    render(session);
  }

  function openStage(session: Session, stage: WorkbenchStage, moveFocus = true) {
    session.stage = stage;
    view.scrollMain(0);
    status(stage === 'policy' ? policyStatus(session) : '');
    render(session);
    if (stage === 'story' && !view.get().models.length) void refreshModels();
    if (stage === 'policy') void showScenarios(session);
    if (stage === 'request') void run(session, '개발 요청을 불러오는 중입니다.', () => previewRequest(session));
    if (moveFocus) view.focus(stageHeadings[stage]);
  }

  function open(frames: readonly BatchFrame[], mode: BatchKind, trigger?: HTMLElement | null) {
    if (dialog.open) return;
    const session: Session = current = { frames: [...frames], ids: frames.map(frame => frame.id), stage: 'story', trigger };
    view.set({
      project: workspaceState.project?.name ?? '프로젝트', screens: frames.map(frame => frame.title),
      titles: titlesOf(session), scopeOpen: !compact.matches, requirement: '', sourceOpen: false, journeyOpen: true,
      policy: undefined, stale: false, discussion: undefined, preview: undefined, receiptHref: undefined,
      scenarios: undefined, guidance: '', status: '', statusError: false, stage: 'story', busy: false,
    });
    renderModels();
    dialog.showModal();
    if (mode === 'policy' && !view.get().models.length) void refreshModels();
    void run(session, '공통 정책을 불러오는 중입니다.', async () => {
      const { policy, stale, discussion } = await request<PolicyReply>('/api/batch-policy', { frameIds: session.ids, action: 'read' });
      if (!active(session)) return;
      showDiscussion(session, discussion);
      showPolicy(session, policy, stale);
      if (mode === 'request') {
        session.stage = 'request';
        render(session);
        await previewRequest(session);
      } else if (sameStory(policy, discussion?.proposal) || Boolean(policy && !discussion?.history.length)) {
        session.stage = 'policy';
        render(session);
        status(policyStatus(session));
        await showScenarios(session);
      } else {
        status(discussion?.proposal ? '스토리를 검토하거나 보완할 내용을 적어 주세요.' : '');
      }
    });
  }

  function submit() {
    const session = current;
    const model = conversationState.selectedModel;
    const requirement = view.get().requirement;
    if (!session || !model || !requirement.trim()) return;
    void run(session, '캔버스 AI가 사용자 스토리를 정리하고 있습니다.', async () => {
      const { discussion, state } = await request<{ discussion: WorkbenchDiscussion; state: Workspace }>('/api/batch-policy', {
        action: 'discuss', frameIds: session.ids, digest: session.policy?.digest ?? null,
        requirement, model,
      });
      workspaceState.state = state;
      if (!active(session)) return;
      view.set({ requirement: '' });
      showDiscussion(session, discussion);
      status(discussion.proposal ? '스토리와 사용 흐름을 확인하거나 수정할 내용을 알려 주세요.' : '캔버스 AI의 질문에 답해 주세요.');
      view.focus(discussion.proposal ? 'batch-work-proposal-title' : 'batch-work-discussion-title');
    });
  }

  function draft() {
    const session = current;
    const model = conversationState.selectedModel;
    const proposal = session?.discussion?.proposal;
    if (!session || !model || !proposal || view.get().requirement.trim()) return;
    void run(session, '확인한 스토리로 정책과 화면별 작업을 구성하고 있습니다.', async () => {
      const { policy, state, question, discussion } = await request<PolicyReply>('/api/batch-policy', {
        action: 'generate', frameIds: session.ids, digest: session.policy?.digest ?? null,
        storyDigest: proposal.digest, model,
      });
      workspaceState.state = state;
      if (!active(session)) return;
      if (question) {
        showDiscussion(session, discussion);
        status('정책을 작성하기 전에 캔버스 AI의 질문에 답해 주세요.');
        return;
      }
      showPolicy(session, policy);
      openStage(session, 'policy');
      status(policy?.approvedAt ? '이 공통 정책이 승인됐습니다.' : '공통 정책 초안이 저장됐습니다. 승인 대기 중입니다.');
    });
  }

  function approve() {
    const session = current;
    void run(session, '공통 정책을 승인하는 중입니다.', async () => {
      if (!session?.policy) throw new TypeError('승인할 공통 정책이 없습니다.');
      const { policy, state } = await request<{ policy: WorkbenchPolicy; state: Workspace }>('/api/batch-policy', {
        action: 'approve', frameIds: session.ids, digest: session.policy.digest,
      });
      workspaceState.state = state;
      if (!active(session)) return;
      showPolicy(session, policy);
      status('이 공통 정책이 승인됐습니다.');
      view.focus(stageHeadings.policy);
    });
  }

  function send() {
    const session = current;
    if (!session?.preview || !approved(session) || session.receipt) return;
    const { preview } = session;
    void run(session, '개발 요청 한 건을 보내는 중입니다.', async () => {
      if (!session.policy) throw new TypeError('전송할 공통 정책이 없습니다.');
      const { request: sent, state } = await request<{ request: WorkbenchReceipt; state: Workspace }>('/api/development-request-send', {
        frameIds: session.ids, digest: session.policy.digest, version: preview.version,
      });
      workspaceState.state = state;
      if (!active(session)) return;
      session.receipt = sent;
      status('선택한 화면 ' + session.ids.length + '개의 개발 요청 한 건을 보냈습니다.');
      view.focus(stageHeadings.request);
    });
  }

  compact.addEventListener('change', () => { if (current) view.set({ scopeOpen: !compact.matches }); });
  dialog.addEventListener('cancel', event => { if (current?.busy) event.preventDefault(); });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    current?.trigger?.focus({ preventScroll: true });
    current = undefined;
  });

  return { open };
}
