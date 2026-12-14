import { renderPolicyDocument, renderPolicyStory } from './policy-document.js';
import { copyText, projectUrl, request, ui } from './canvas-context.js';
import { workspaceState } from './canvas-state.js';

export function createBatchWork() {
  const dialog = ui['batch-work-dialog'];
  const input = ui['batch-work-requirement'];
  const policyButton = ui['batch-work-policy'];
  const requestButton = ui['batch-work-request'];
  const refineButton = ui['batch-work-refine'];
  const draftButton = ui['batch-work-generate'];
  const approveButton = ui['batch-work-approve'];
  const sendButton = ui['batch-work-send'];
  const receiptLink = ui['batch-work-receipt'];
  const scope = ui['batch-work-scope'];
  const compact = matchMedia('(max-width: 720px)');
  const navigators = [...dialog.querySelectorAll('[data-workbench-stage]')];
  const stageHeadings = { story: ui['batch-work-discussion-title'], policy: ui['batch-work-policy-heading'],
    request: ui['batch-work-request-heading'] };
  let current;

  function status(message, error = false) {
    const feedback = ui['batch-work-status'];
    feedback.textContent = message;
    feedback.classList.toggle('error', error);
  }

  function approved(session) {
    return Boolean(session.policy?.approvedAt && !session.stale);
  }

  function sameStory(policy, proposal) {
    return policy && proposal && JSON.stringify(policy.story) === JSON.stringify(proposal.story) &&
      JSON.stringify(policy.journey) === JSON.stringify(proposal.journey);
  }

  function policyStatus(session) {
    if (session.stale) return '화면 변경 · 재검토 필요';
    if (approved(session)) return '정책 승인됨';
    return session.policy ? '정책 승인 대기' : '';
  }

  function render(session) {
    const { policy, stale, stage, receipt, preview, busy, discussion } = session;
    const onStory = stage === 'story';
    const onPolicy = stage === 'policy';
    const onRequest = stage === 'request';
    const hasProposal = Boolean(discussion?.proposal);
    const isApproved = approved(session);
    const writing = Boolean(input.value.trim());
    for (const navigator of navigators) {
      const active = stage === navigator.dataset.workbenchStage;
      if (active) navigator.setAttribute('aria-current', 'step');
      else navigator.removeAttribute('aria-current');
      navigator.disabled = Boolean(busy);
      ui[navigator.getAttribute('aria-controls')].hidden = !active;
    }
    ui['batch-work-main'].setAttribute('aria-busy', String(Boolean(busy)));
    ui['batch-work-form'].hidden = !onStory;
    ui['batch-work-review'].hidden = !policy;
    ui['batch-work-policy-empty'].hidden = Boolean(policy);
    ui['batch-work-discussion'].hidden = !discussion?.history.length;
    ui['batch-work-story-intro'].hidden = hasProposal;
    ui['batch-work-version'].hidden = !policy;
    const badge = ui['batch-work-version-status'];
    badge.textContent = policyStatus(session);
    badge.dataset.approved = String(isApproved);
    refineButton.hidden = draftButton.hidden = !onStory || !hasProposal;
    draftButton.disabled = Boolean(busy || writing);
    const discuss = ui['batch-work-discuss'];
    discuss.disabled = Boolean(busy || !writing);
    discuss.classList.toggle('primary', !hasProposal);
    discuss.classList.toggle('secondary', hasProposal);
    input.disabled = Boolean(busy);
    const openPolicy = onRequest && !isApproved && Boolean(policy);
    policyButton.hidden = !(onPolicy && !policy || onRequest && !isApproved);
    policyButton.textContent = openPolicy ? '공통 정책 검토' : '공통 정책 작성';
    requestButton.hidden = !onPolicy || !isApproved;
    approveButton.hidden = !onPolicy || !policy || isApproved || stale;
    sendButton.hidden = !onRequest || !isApproved || !preview || Boolean(receipt);
    receiptLink.hidden = !onRequest || !receipt;
    for (const button of [ui['batch-work-close'], policyButton, requestButton, refineButton, approveButton, sendButton]) {
      button.disabled = Boolean(busy);
    }
    ui['batch-work-request-summary'].hidden = !onRequest || !isApproved || !preview;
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
    const history = ui['batch-work-history'];
    history.replaceChildren(...(discussion?.history ?? []).map(message => {
      const item = document.createElement('li');
      item.dataset.role = message.role;
      const who = document.createElement('strong');
      const body = document.createElement('p');
      who.textContent = message.role === 'user' ? '나' : '캔버스 AI';
      body.textContent = message.text;
      item.append(who, body);
      return item;
    }));
    render(session);
    history.scrollTop = history.scrollHeight;
  }

  function showPolicy(session, policy, stale = false) {
    session.policy = policy;
    session.stale = stale;
    if (policy) {
      ui['batch-work-story'].hidden = !policy.story;
      renderPolicyStory(ui['batch-work-story-facts'], policy.story);
      ui['batch-work-policy-title'].textContent = policy.title;
      ui['batch-work-source'].textContent = policy.source;
      ui['batch-work-version-title'].textContent = policy.title;
      ui['batch-work-version-digest'].textContent = '버전 ' + policy.digest.slice(0, 12);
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

  async function showScenarios(session) {
    const policy = session.policy;
    const host = ui['batch-work-scenarios'];
    if (!policy || session.scenarioDigest === policy.digest) return;
    host.textContent = '검증 기준을 불러오는 중입니다.';
    session.scenarioDigest = policy.digest;
    try {
      const { document: parsed } = await request('/api/policy-document', { source: policy.source });
      if (current !== session || session.policy?.digest !== policy.digest) return;
      if (parsed?.sections?.length) {
        renderPolicyDocument(host, { ...parsed, description: '' }, policy.source, 6);
        return;
      }
      host.textContent = '아래 Gherkin 원문에서 검증 기준을 확인하세요.';
    } catch {
      if (current !== session || session.policy?.digest !== policy.digest) return;
      session.scenarioDigest = undefined;
      host.textContent = '아래 Gherkin 원문에서 검증 기준을 확인하세요.';
    }
    ui['batch-work-source-detail'].open = true;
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

  function requestSummary(session) {
    const { brief } = session.preview;
    ui['batch-work-request-title'].textContent = brief.title;
    const facts = [['전달 대상', '에이전트 수신함'], ['대상 저장소', brief.repository || '이 프로젝트'],
      ['정책 버전', brief.digest.slice(0, 12)]];
    ui['batch-work-request-facts'].replaceChildren(...facts.map(([label, value]) => {
      const row = document.createElement('div');
      const title = document.createElement('dt');
      const detail = document.createElement('dd');
      title.textContent = label;
      detail.textContent = value;
      row.append(title, detail);
      return row;
    }));
    const titles = new Map(session.frames.map(frame => [frame.id, frame.title]));
    ui['batch-work-request-scope'].replaceChildren(...(brief.batch?.tasks ?? []).map(task => {
      const row = document.createElement('li');
      const name = document.createElement('strong');
      const instruction = document.createElement('p');
      name.textContent = titles.get(task.frameId);
      instruction.textContent = task.instruction;
      row.append(name, instruction);
      return row;
    }));
  }

  async function previewRequest(session) {
    session.preview = session.receipt = undefined;
    const guidance = ui['batch-work-request-guidance'];
    if (!approved(session)) {
      const message = session.policy
        ? '이 공통 정책을 검토하고 승인하면 개발 요청을 보낼 수 있습니다.'
        : '선택한 화면의 공통 정책을 작성하고 승인하면 개발 요청을 보낼 수 있습니다.';
      guidance.textContent = message;
      status('');
      return;
    }
    guidance.textContent = '';
    const result = await request('/api/development-request-preview', {
      frameIds: session.ids, digest: session.policy.digest,
    });
    session.preview = result;
    session.receipt = result.request;
    status(result.request ? '이 버전의 묶음 개발 요청 한 건이 이미 전송됐습니다.' : '');
    guidance.textContent = '선택한 화면 ' + session.ids.length + '개의 작업을 한 건으로 검토합니다.';
    requestSummary(session);
  }

  function openStage(session, stage, moveFocus = true) {
    session.stage = stage;
    ui['batch-work-main'].scrollTop = 0;
    status(stage === 'policy' ? policyStatus(session) : '');
    render(session);
    if (stage === 'policy') void showScenarios(session);
    if (stage === 'request') void run(session, '개발 요청을 불러오는 중입니다.', () => previewRequest(session));
    if (moveFocus) stageHeadings[stage].focus({ preventScroll: true });
  }

  function open(frames, mode, trigger) {
    const session = current = { frames: [...frames], ids: frames.map(frame => frame.id), stage: 'story', trigger };
    ui['batch-work-project'].textContent = workspaceState.project?.name ?? '프로젝트';
    ui['batch-work-screen-count'].textContent = frames.length + '개';
    ui['batch-work-screens'].replaceChildren(...frames.map(frame => {
      const item = document.createElement('li');
      item.textContent = frame.title;
      return item;
    }));
    scope.open = !compact.matches;
    input.value = '';
    ui['batch-work-source-detail'].open = false;
    ui['batch-work-story-journey'].open = true;
    dialog.showModal();
    void run(session, '공통 정책을 불러오는 중입니다.', async () => {
      const { policy, stale, discussion } = await request('/api/batch-policy', { frameIds: session.ids, action: 'read' });
      showDiscussion(session, discussion);
      showPolicy(session, policy, stale);
      if (mode === 'request') {
        session.stage = 'request';
        await previewRequest(session);
      } else if (sameStory(policy, discussion?.proposal) || Boolean(policy && !discussion?.history.length)) {
        session.stage = 'policy';
        status(policyStatus(session));
        await showScenarios(session);
      } else {
        status(discussion?.proposal ? '스토리를 검토하거나 보완할 내용을 적어 주세요.' : '');
      }
    });
  }

  compact.addEventListener('change', () => { if (current) scope.open = !compact.matches; });
  dialog.addEventListener('cancel', event => { if (current?.busy) event.preventDefault(); });
  ui['batch-work-close'].addEventListener('click', () => { if (!current?.busy) dialog.close(); });
  dialog.addEventListener('close', () => {
    current?.trigger.focus({ preventScroll: true });
    current = undefined;
  });

  for (const navigator of navigators) {
    navigator.addEventListener('click', () => {
      if (current && !current.busy && current.stage !== navigator.dataset.workbenchStage) {
        openStage(current, navigator.dataset.workbenchStage);
      }
    });
  }
  policyButton.addEventListener('click', () => {
    if (!current) return;
    openStage(current, current.stage === 'request' && current.policy ? 'policy' : 'story');
    if (current.stage === 'story') input.focus();
  });
  refineButton.addEventListener('click', () => input.focus());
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
      ui[discussion.proposal ? 'batch-work-proposal-title' : 'batch-work-discussion-title'].focus({ preventScroll: true });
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
      openStage(session, 'policy');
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
      stageHeadings.policy.focus({ preventScroll: true });
    });
  });

  requestButton.addEventListener('click', () => { if (current) openStage(current, 'request'); });

  sendButton.addEventListener('click', () => {
    const session = current;
    if (!session?.preview || !approved(session) || session.receipt) return;
    void run(session, '개발 요청 한 건을 보내는 중입니다.', async () => {
      const { request: sent, state } = await request('/api/development-request-send', {
        frameIds: session.ids, digest: session.policy.digest, version: session.preview.version,
      });
      workspaceState.state = state;
      session.receipt = sent;
      status('선택한 화면 ' + session.ids.length + '개의 개발 요청 한 건을 보냈습니다.');
      stageHeadings.request.focus({ preventScroll: true });
    });
  });

  ui['batch-work-copy'].addEventListener('click', async event => {
    if (!current?.policy) return;
    try {
      await copyText(current.policy.source, event.currentTarget);
      status('정책 원문을 복사했습니다.');
    } catch { status('원문 복사에 실패했습니다. 원문을 선택해 복사해 주세요.', true); }
  });

  return { open };
}
