import { renderPolicyStory } from './policy-document.js';
import { projectUrl, request, ui } from './canvas-context.js';
import { workspaceState } from './canvas-state.js';

export function createBatchWork() {
  const dialog = ui['batch-work-dialog'];
  const input = ui['batch-work-requirement'];
  const policyButton = ui['batch-work-policy'];
  const requestButton = ui['batch-work-request'];
  const draftButton = ui['batch-work-generate'];
  const approveButton = ui['batch-work-approve'];
  const sendButton = ui['batch-work-send'];
  const receiptLink = ui['batch-work-receipt'];
  let current;

  function status(message, error = false) {
    const feedback = ui['batch-work-status'];
    feedback.textContent = message;
    feedback.classList.toggle('error', error);
  }

  function render(session) {
    const { policy, stale, mode, receipt, preview, busy } = session;
    const edit = mode === 'policy';
    const approved = Boolean(policy?.approvedAt && !stale);
    ui['batch-work-title'].textContent = edit ? '선택한 화면의 공통 정책' : '묶음 개발 요청';
    ui['batch-work-form'].hidden = !edit;
    ui['batch-work-review'].hidden = !policy;
    ui['batch-work-discussion'].hidden = !edit || !session.discussion?.history.length;
    draftButton.hidden = !edit || !session.discussion?.proposal;
    draftButton.disabled = busy || Boolean(input.value.trim());
    ui['batch-work-discuss'].disabled = busy || !input.value.trim();
    input.disabled = busy;
    policyButton.hidden = edit || approved;
    requestButton.hidden = !edit || !approved;
    approveButton.hidden = !edit || !policy || approved || stale;
    sendButton.hidden = edit || !preview || Boolean(receipt);
    receiptLink.hidden = edit || !receipt;
    for (const button of [ui['batch-work-close'], policyButton, requestButton, approveButton, sendButton]) {
      button.disabled = busy;
    }
    if (receipt) receiptLink.href = projectUrl('/work?' + new URLSearchParams({ request: receipt.id }));
  }

  function showDiscussion(session, discussion) {
    session.discussion = discussion;
    const proposal = discussion?.proposal;
    ui['batch-work-proposal'].hidden = !proposal;
    renderPolicyStory(ui['batch-work-proposal-facts'], proposal?.story);
    ui['batch-work-proposal-journey'].replaceChildren(...(proposal?.journey ?? []).map(step => {
      const item = document.createElement('li');
      item.textContent = step;
      return item;
    }));
    ui['batch-work-history'].replaceChildren(...(discussion?.history ?? []).map(message => {
      const item = document.createElement('li');
      const who = document.createElement('strong');
      const body = document.createElement('p');
      who.textContent = message.role === 'user' ? '나' : '캔버스 AI';
      body.textContent = message.text;
      item.append(who, body);
      return item;
    }));
    render(session);
  }

  function showPolicy(session, policy, stale = false) {
    session.policy = policy;
    session.stale = stale;
    if (policy) {
      ui['batch-work-story'].hidden = !policy.story;
      renderPolicyStory(ui['batch-work-story-facts'], policy.story);
      ui['batch-work-policy-title'].textContent = policy.title;
      ui['batch-work-source'].textContent = policy.source;
      const titles = new Map(session.frames.map(frame => [frame.id, frame.title]));
      ui['batch-work-tasks'].replaceChildren(...policy.tasks.map(task => {
        const row = document.createElement('div');
        const name = document.createElement('dt');
        const description = document.createElement('dd');
        name.textContent = titles.get(task.frameId);
        if (task.contribution) {
          const outcome = document.createElement('p');
          outcome.textContent = task.contribution;
          description.append(outcome);
        }
        const work = document.createElement('p');
        work.textContent = task.instruction;
        description.append(work);
        row.append(name, description);
        return row;
      }));
    }
    render(session);
  }

  async function run(session, message, action) {
    if (!session || session.busy) return;
    session.busy = true;
    status(message);
    render(session);
    try { await action(); }
    catch (error) { status(error.message, true); }
    finally {
      session.busy = false;
      render(session);
    }
  }

  async function previewRequest(session) {
    session.preview = session.receipt = undefined;
    if (!session.policy?.approvedAt || session.stale) {
      status('선택한 화면의 공통 정책을 작성하고 승인하면 개발 요청을 보낼 수 있습니다.');
      return;
    }
    const result = await request('/api/development-request-preview', {
      frameIds: session.ids, digest: session.policy.digest,
    });
    session.preview = result;
    session.receipt = result.request;
    status(result.request ? '이 버전의 묶음 개발 요청 한 건이 이미 전송됐습니다.'
      : '아래 작업 범위를 확인한 뒤 선택한 화면 전체를 개발 요청 한 건으로 보내세요.');
  }

  function open(frames, mode, trigger) {
    const session = current = { frames: [...frames], ids: frames.map(frame => frame.id), mode, trigger };
    ui['batch-work-targets-title'].textContent = '대상 화면 ' + frames.length + '개';
    ui['batch-work-screens'].replaceChildren(...frames.map(frame => {
      const item = document.createElement('li');
      item.textContent = frame.title;
      return item;
    }));
    input.value = '';
    ui['batch-work-source-detail'].open = true;
    dialog.showModal();
    void run(session, '공통 정책을 불러오는 중입니다.', async () => {
      const { policy, stale, discussion } = await request('/api/batch-policy', { frameIds: session.ids, action: 'read' });
      showDiscussion(session, discussion);
      showPolicy(session, policy, stale);
      if (mode === 'request') await previewRequest(session);
      else status(stale ? '대상 화면 버전이 바뀌었습니다. 현재 화면으로 초안을 다시 작성해 주세요.'
        : policy?.approvedAt ? '이 공통 정책이 승인됐습니다.' : policy ? '공통 정책 초안이 저장됐습니다. 승인 대기 중입니다.' : '');
    });
  }

  dialog.addEventListener('cancel', event => { if (current?.busy) event.preventDefault(); });
  ui['batch-work-close'].addEventListener('click', () => { if (!current?.busy) dialog.close(); });
  dialog.addEventListener('close', () => {
    current?.trigger.focus({ preventScroll: true });
    current = undefined;
  });

  policyButton.addEventListener('click', () => {
    current.mode = 'policy';
    render(current);
    status('');
    input.focus();
  });
  input.addEventListener('input', () => { if (current) render(current); });

  ui['batch-work-form'].addEventListener('submit', event => {
    event.preventDefault();
    const session = current;
    if (!input.value.trim()) return;
    void run(session, '캔버스 AI가 사용자 스토리를 정리하고 있습니다.', async () => {
      const { discussion, state } = await request('/api/batch-policy', {
        action: 'discuss', frameIds: session.ids, digest: session.policy?.digest ?? null,
        requirement: input.value, model: ui.model.value || undefined,
      });
      workspaceState.state = state;
      input.value = '';
      showDiscussion(session, discussion);
      status(discussion.proposal ? '스토리와 사용 흐름을 확인하거나 수정할 내용을 알려 주세요.' : '캔버스 AI의 질문에 답해 주세요.');
    });
  });

  draftButton.addEventListener('click', () => {
    const session = current;
    if (!session?.discussion?.proposal || input.value.trim()) return;
    void run(session, '확인한 스토리로 정책과 화면별 작업을 구성하고 있습니다.', async () => {
      const { policy, state, question, discussion } = await request('/api/batch-policy', {
        action: 'generate', frameIds: session.ids, digest: session.policy?.digest ?? null,
        storyDigest: session.discussion.proposal.digest, model: ui.model.value || undefined,
      });
      workspaceState.state = state;
      if (question) {
        showDiscussion(session, discussion);
        status('정책을 작성하기 전에 캔버스 AI의 질문에 답해 주세요.');
        return;
      }
      showPolicy(session, policy);
      status(policy.approvedAt ? '이 공통 정책이 승인됐습니다.' : '공통 정책 초안이 저장됐습니다. 승인 대기 중입니다.');
    });
  });

  approveButton.addEventListener('click', () => {
    const session = current;
    void run(session, '공통 정책을 승인하는 중입니다.', async () => {
      const { policy, state } = await request('/api/batch-policy', {
        action: 'approve', frameIds: session.ids, digest: session.policy.digest,
      });
      workspaceState.state = state;
      showPolicy(session, policy);
      status('이 공통 정책이 승인됐습니다.');
    });
  });

  requestButton.addEventListener('click', () => {
    const session = current;
    session.mode = 'request';
    void run(session, '개발 요청을 불러오는 중입니다.', () => previewRequest(session));
  });

  sendButton.addEventListener('click', () => {
    const session = current;
    void run(session, '개발 요청 한 건을 보내는 중입니다.', async () => {
      const { request: sent, state } = await request('/api/development-request-send', {
        frameIds: session.ids, digest: session.policy.digest, version: session.preview.version,
      });
      workspaceState.state = state;
      session.receipt = sent;
      status('선택한 화면 ' + session.ids.length + '개의 개발 요청 한 건을 보냈습니다.');
    });
  });

  return { open };
}
