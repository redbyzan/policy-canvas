import {
  copyText,
  dialogueTarget,
  formatReviewTime,
  notice,
  policyTarget,
  projectUrl,
  request,
  ui,
  work,
} from './canvas-context.js';
import { activity, navigationState, workspaceState } from './canvas-state.js';
import { mountDevelopmentInbox } from './development-inbox.js';
import { developmentBriefText, developmentRequestMessage } from './development-request-message.mjs';

export function createDelivery({ policyCommands, reviewCommands, shellCommands, workflowCommands }) {
  let developmentRequestSession;
  let handoffSession;
  let handoffReviewSession;
  const developmentStatuses = {
    draft: '전송 전', sent: '수신함에 전송됨', queued: 'Codex 알림 등록됨', awaiting: '개발 승인 대기',
    approved: '개발 승인', completed: '개발 완료', declined: '반려', stale: '새 버전 필요',
  };

  const openDevelopmentInbox = mountDevelopmentInbox({ ui, request, projectUrl, statuses: developmentStatuses });

  async function openDevelopmentApproval(requestId) {
    const dialog = ui['development-approval'];
    const status = ui['development-approval-status'];
    const actions = ui['development-approval-actions'];
    const inbox = ui['development-approval-inbox'];
    const token = new URLSearchParams(location.hash.slice(1)).get('token');
    inbox.href = projectUrl('/?' + new URLSearchParams({ inbox: requestId }));
    dialog.addEventListener('close', () => location.replace(inbox.href), { once: true });
    dialog.showModal();
    const decide = (action, version) => request('/api/browser-development-decision', { requestId, token, action, version });
    const showStatus = entry => { status.textContent = entry.codexContinuationPending
      ? '개발 승인 완료 · Codex 대화에 지시서를 전달합니다.' : developmentStatuses[entry.status] ?? entry.status; };
    try {
      const { request: entry, brief, version } = await decide('open');
      ui['development-approval-brief'].textContent = brief.title;
      ui['development-approval-target'].textContent = [brief.project.name, brief.repository, brief.build.commit].filter(Boolean).join(' · ');
      const scope = ui['development-approval-scope'];
      scope.textContent = developmentBriefText(brief);
      scope.hidden = false;
      showStatus(entry);
      if (entry.status !== 'awaiting') return;
      actions.hidden = false;
      const buttons = [ui['development-approval-accept'], ui['development-approval-decline']];
      for (const button of buttons) {
        button.addEventListener('click', async () => {
          for (const control of buttons) control.disabled = true;
          try {
            const result = await decide(button.value, version);
            showStatus(result.request);
            actions.hidden = true;
            inbox.focus();
          } catch (error) {
            status.textContent = error.message;
          } finally {
            for (const control of buttons) control.disabled = false;
          }
        });
      }
    } catch (error) {
      status.textContent = error.message;
    }
  }

  const developmentDialog = ui['development-request-dialog'];

  function developmentStatus(message, error = false) {
    const status = ui['development-request-status'];
    status.textContent = message;
    status.classList.toggle('error', error);
    status.hidden = !message;
  }

  function renderDevelopmentChannel(session) {
    const channel = ui['development-request-channel'].value;
    const github = channel === 'github';
    const file = channel === 'file';
    const { brief, frame, digest, projectName, repository } = session;
    const ready = Boolean(brief);
    const hasGitHubPrototype = session.frameId === workspaceState.handoffFrameId;
    const receipt = channel === 'inbox' && session.receipt;
    ui['development-request-facts'].hidden = false;
    ui['development-request-project'].textContent = github ? repository || '저장소 연결 대기' : file ? '이 기기' : projectName + ' 수신함';
    ui['development-request-repository'].textContent = repository || '미연결';
    ui['development-request-screen'].textContent = brief?.screen.title ?? frame.title;
    ui['development-request-build'].textContent = (brief?.build.commit ?? frame.commit ?? frame.artifact ?? '').slice(0, 12) || '미확인';
    ui['development-request-digest'].textContent = digest || '아직 작성하지 않음';
    ui['development-request-verification'].textContent = github && hasGitHubPrototype
      ? '전달용 수동 확인 · 현재 버전 확인 후 포함' : '전달용 수동 확인 미포함';
    ui['development-request-requirements'].textContent = !session.approved ? '현재 정책 버전 승인' : github ?
      '비공개 GitHub 저장소 연결과 현재 버전의 전달용 수동 확인' :
      file ? '현재 승인 정책의 개발 요청 JSON' : '현재 승인본 · 수신함 접수 후 요청 상세에서 추적';
    ui['development-request-actions'].hidden = false;
    ui['development-request-policy-link'].hidden = session.approved;
    ui['development-request-policy-link'].textContent = session.openPolicy && !work(session.frameId).draft
      ? '정책 작성하기' : '정책 검토 열기';
    ui['development-request-policy-link'].href = session.reviewLink ?? workflowCommands.workflowDraftLink(session.frameId);
    ui['development-request-send'].hidden = !ready || github || file || Boolean(receipt);
    ui['development-request-github'].hidden = !ready || !github;
    ui['development-request-github'].disabled = !hasGitHubPrototype || !repository;
    ui['development-request-download'].hidden = !ready || !file;
    ui['development-request-receipt'].hidden = !receipt;
    if (github && ready && !hasGitHubPrototype) developmentStatus('이 화면에는 GitHub 전달용 오프라인 프로토타입이 연결돼 있지 않습니다.');
    else if (github && ready && !repository) developmentStatus('프로젝트 설정에서 비공개 GitHub 저장소를 연결해 주세요.');
    else if (session.error) developmentStatus(session.error, true);
    else if (session.loading) developmentStatus('개발 요청을 불러오고 있습니다.');
    else developmentStatus('');
  }

  function showDevelopmentReceipt(session, receipt) {
    session.receipt = receipt;
    ui['development-request-id'].textContent = receipt.id;
    ui['development-request-details'].href = projectUrl('/work?' + new URLSearchParams({ request: receipt.id }));
    ui['development-request-receipt-note'].textContent = session.codexEnabled
      ? '개발 승인 상태는 요청 상세에서 확인하세요.'
      : '같은 프로젝트에 연결된 코딩 에이전트에서 열 수 있습니다.';
    renderDevelopmentChannel(session);
    ui['development-request-details'].focus({ preventScroll: true });
  }

  async function handleDevelopmentError(session, error) {
    if (developmentRequestSession !== session) return;
    session.loading = false;
    session.error = error.message;
    if (error.status !== 409) {
      renderDevelopmentChannel(session);
      return;
    }
    session.approved = false;
    session.brief = undefined;
    ui['development-request-policy'].hidden = true;
    const params = new URLSearchParams({ screen: session.frameId, panel: 'policy' });
    session.reviewLink = projectUrl('/?' + params);
    renderDevelopmentChannel(session);
    try {
      const { review } = await request('/api/agent-review?' + new URLSearchParams({ screen: session.frameId }));
      if (developmentRequestSession !== session || !review?.digest) return;
      params.set('draft', review.digest);
      session.digest = review.digest;
      session.reviewLink = projectUrl('/?' + params);
      renderDevelopmentChannel(session);
    } catch { /* The policy panel can resolve the latest version on navigation. */ }
  }

  async function openDevelopmentRequest(frameId, trigger, { openPolicy } = {}) {
    const frame = navigationState.frames.get(frameId);
    if (!frame) return;
    const digest = work(frameId).draft?.digest;
    const session = developmentRequestSession = {
      frameId, frame, digest, trigger, openPolicy, approved: Boolean(policyCommands.approved(frameId)),
      projectName: ui['project-select'].selectedOptions[0]?.textContent ?? workspaceState.project?.name ?? '프로젝트',
      repository: ui['project-repository'].title || null,
    };
    session.loading = session.approved;
    ui['development-request-channel'].value = 'inbox';
    ui['development-request-policy'].hidden = true;
    renderDevelopmentChannel(session);
    developmentDialog.showModal();
    if (!session.approved) return;
    try {
      const { brief, version, codexEnabled, request: sent } = await request('/api/development-request-preview', { frameId, digest });
      if (developmentRequestSession !== session) return;
      Object.assign(session, { brief, version, codexEnabled, projectId: brief.project.id,
        projectName: brief.project.name, repository: brief.repository, loading: false });
      ui['development-request-policy-title'].textContent = brief.title;
      ui['development-request-gherkin'].textContent = brief.gherkin;
      ui['development-request-policy'].hidden = false;
      if (sent) showDevelopmentReceipt(session, sent);
      else renderDevelopmentChannel(session);
    } catch (error) {
      await handleDevelopmentError(session, error);
    }
  }

  function trustedGitHubUrl(value) {
    if (typeof value !== 'string' || !value) return;
    try {
      const url = new URL(value, location.href);
      if (url.protocol !== 'https:' || url.hostname !== 'github.com') return;
      return url.href;
    } catch { return; }
  }

  function handoffStatus(message, error = false) {
    ui['handoff-status'].textContent = message;
    ui['handoff-status'].classList.toggle('error', error && Boolean(message));
    ui['handoff-status'].hidden = !message;
  }

  function loadHandoffPreview(session) {
    handoffStatus('개발 요청 내용을 확인하고 있습니다.');
    void shellCommands.perform('', async () => {
      try {
        session.preview = await request('/api/handoff-preview', { frameId: session.frameId, digest: session.digest });
        if (handoffSession !== session) return;
        const preview = session.preview;
        ui['handoff-repository'].textContent = preview.repository ?? '';
        ui['handoff-screen'].textContent = [preview.screen?.title, preview.screen?.surface].filter(Boolean).join(' · ');
        ui['handoff-build'].textContent = [preview.build?.commit?.slice(0, 9), preview.build?.artifact].filter(Boolean).join(' · ');
        ui['handoff-design'].textContent = preview.design
          ? [preview.design.label, preview.design.version].filter(Boolean).join(' · ') : '연결된 디자인 시스템 없음';
        ui['handoff-review-note'].textContent = preview.review
          ? ['포함', formatReviewTime(preview.review.at), preview.review.observed].filter(Boolean).join(' · ') : '미포함';
        ui['handoff-policy-title'].textContent = preview.title ?? '';
        reviewCommands.setInlinePolicy('handoff-gherkin', preview.gherkin);
        ui['handoff-file-count'].textContent = preview.files?.length ? String(preview.files.length) + '개' : '';
        ui['handoff-files'].replaceChildren(...(preview.files ?? []).map(file => {
          const item = document.createElement('li');
          item.textContent = file;
          return item;
        }));
        ui['handoff-facts'].hidden = false;
        ui['handoff-policy'].hidden = false;
        ui['handoff-files-section'].hidden = !preview.files?.length;
        handoffStatus('');
        ui['handoff-confirm'].hidden = false;
      } catch (error) {
        if (handoffSession !== session) return;
        handoffStatus(error.message || '개발 요청 미리보기를 불러오지 못했습니다.', true);
        ui['handoff-retry'].hidden = false;
      }
    });
  }

  function handoffReviewStatus(message, error = false) {
    ui['handoff-review-status'].textContent = message;
    ui['handoff-review-status'].classList.toggle('error', error && Boolean(message));
    ui['handoff-review-status'].hidden = !message;
  }

  function reviewFrameSource(frame) {
    return typeof frame === 'string' && /^\/[^/\\]/.test(frame) && !/\s/.test(frame) ? frame : '';
  }

  function mount() {
    ui['send-development-request'].addEventListener('click', event => openDevelopmentRequest(policyTarget(), event.currentTarget));

    ui['ai-send-development-request'].addEventListener('click', event => openDevelopmentRequest(dialogueTarget(), event.currentTarget));

    ui['development-request-channel'].addEventListener('change', () => {
      if (developmentRequestSession) renderDevelopmentChannel(developmentRequestSession);
    });

    ui['development-request-close'].addEventListener('click', () => developmentDialog.close());

    ui['development-request-policy-link'].addEventListener('click', event => {
      const session = developmentRequestSession;
      if (!session?.openPolicy || session.reviewLink || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      session.trigger = undefined;
      developmentDialog.close();
      session.openPolicy();
    });

    developmentDialog.addEventListener('cancel', event => {
      if (developmentRequestSession?.sending) event.preventDefault();
    });

    developmentDialog.addEventListener('close', () => {
      const trigger = developmentRequestSession?.trigger;
      developmentRequestSession = undefined;
      if (!ui['handoff-dialog'].open) trigger?.focus({ preventScroll: true });
    });

    ui['development-request-send'].addEventListener('click', async () => {
      const session = developmentRequestSession;
      if (!session?.version || session.sending || session.receipt || ui['development-request-channel'].value !== 'inbox') return;
      const { frameId, digest, version } = session;
      session.sending = true;
      const controls = ['send', 'close', 'channel'].map(id => ui['development-request-' + id]);
      for (const control of controls) control.disabled = true;
      developmentStatus('프로젝트 수신함에 보내고 있습니다.');
      try {
        const result = await request('/api/development-request-send', { frameId, digest, version });
        workspaceState.state = result.state;
        showDevelopmentReceipt(session, result.request);
        shellCommands.renderWork();
      } catch (error) {
        await handleDevelopmentError(session, error);
      } finally {
        session.sending = false;
        for (const control of controls) control.disabled = false;
      }
    });

    ui['development-request-copy'].addEventListener('click', async event => {
      const session = developmentRequestSession;
      if (!session?.receipt) return;
      const prompt = developmentRequestMessage({ projectId: session.projectId, requestId: session.receipt.id });
      try {
        await copyText(prompt, event.currentTarget);
        if (developmentRequestSession === session) developmentStatus('에이전트에 붙여넣을 문구를 복사했습니다.');
      } catch {
        if (developmentRequestSession === session) developmentStatus('문구를 복사하지 못했습니다. 개발지시서 ID를 복사해 주세요.', true);
      }
    });

    ui['development-request-download'].addEventListener('click', () => {
      const session = developmentRequestSession;
      if (!session?.brief || session.sending || ui['development-request-channel'].value !== 'file') return;
      const { frameId, digest } = session;
      void shellCommands.perform('', async () => {
        try {
          const output = await request('/api/export-request', { digest, frameId });
          if (developmentRequestSession !== session) return;
          const url = URL.createObjectURL(new Blob([JSON.stringify(output, null, 2) + '\n'], { type: 'application/json' }));
          const link = document.createElement('a');
          link.href = url;
          link.download = 'development-request-' + frameId + '-' + digest.slice(0, 8) + '.json';
          document.body.append(link);
          link.click();
          link.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          developmentStatus(link.download + ' 다운로드를 시작했습니다. 외부 수신 상태는 확인할 수 없습니다.');
        } catch (error) {
          await handleDevelopmentError(session, error);
        }
      });
    });

    ui['development-request-github'].addEventListener('click', () => {
      const target = developmentRequestSession;
      if (!target?.brief || target.frameId !== workspaceState.handoffFrameId || !target.repository || activity.busy) return;
      if (!policyCommands.approved(target.frameId) || target.digest !== work(target.frameId).draft.digest) {
        void handleDevelopmentError(target, { status: 409, message: '변경된 정책 버전을 다시 확인해 주세요.' });
        return;
      }
      const { frameId, digest, trigger } = target;
      const session = handoffSession = { frameId, digest, sending: false, trigger };
      developmentDialog.close();
      ui['handoff-status'].hidden = true;
      ui['handoff-facts'].hidden = true;
      ui['handoff-policy'].hidden = true;
      ui['handoff-files-section'].hidden = true;
      ui['handoff-result'].hidden = true;
      ui['handoff-confirm'].hidden = true;
      ui['handoff-confirm'].disabled = false;
      ui['handoff-confirm'].textContent = '개발 요청 확정';
      ui['handoff-retry'].hidden = true;
      ui['handoff-cancel'].hidden = false;
      ui['handoff-cancel'].disabled = false;
      ui['handoff-dialog'].showModal();
      ui['handoff-cancel'].focus({ preventScroll: true });
      loadHandoffPreview(session);
    });

    ui['handoff-retry'].addEventListener('click', () => {
      const session = handoffSession;
      if (!session || session.preview || activity.busy) return;
      ui['handoff-retry'].hidden = true;
      loadHandoffPreview(session);
    });

    ui['handoff-confirm'].addEventListener('click', () => {
      const session = handoffSession;
      if (!session || activity.busy) return;
      if (session.result) return ui['handoff-dialog'].close();
      if (!session.preview || session.sending) return;
      session.sending = true;
      ui['handoff-confirm'].disabled = true;
      ui['handoff-cancel'].disabled = true;
      ui['handoff-retry'].hidden = true;
      handoffStatus('개발 요청을 보내고 있습니다.');
      void shellCommands.perform('', async () => {
        try {
          session.result = await request('/api/handoff-submit',
            { frameId: session.frameId, digest: session.digest, id: session.preview.id });
          session.sending = false;
          if (handoffSession !== session) return;
          const result = session.result;
          const heading = document.createElement('p');
          heading.className = 'handoff-result-heading';
          heading.textContent = '개발 요청 #' + result.number + '을 보냈습니다.';
          ui['handoff-result'].replaceChildren(heading);
          if (result.commit) {
            const commit = document.createElement('p');
            commit.className = 'screen-notes';
            commit.textContent = '커밋 ' + String(result.commit).slice(0, 9);
            ui['handoff-result'].append(commit);
          }
          const links = document.createElement('p');
          links.className = 'handoff-result-links';
          for (const [label, value] of [['이슈 보기', result.url], ['폴더 보기', result.folderUrl]]) {
            if (!value) continue;
            const href = trustedGitHubUrl(value);
            const link = document.createElement(href ? 'a' : 'span');
            if (href) {
              link.href = href;
              link.target = '_blank';
              link.rel = 'noopener noreferrer';
            }
            link.textContent = label + (href ? '' : ' · ' + value);
            links.append(link);
          }
          const tracking = document.createElement('a');
          tracking.href = projectUrl('/work#requests');
          tracking.textContent = '개발 요청 보기';
          links.append(tracking);
          ui['handoff-result'].append(links);
          ui['handoff-result'].hidden = false;
          ui['handoff-cancel'].hidden = true;
          ui['handoff-confirm'].disabled = false;
          ui['handoff-confirm'].textContent = '닫기';
          handoffStatus('');
          notice('개발 요청 #' + result.number + '을 보냈습니다.');
        } catch (error) {
          session.sending = false;
          if (handoffSession !== session) return;
          ui['handoff-confirm'].disabled = false;
          ui['handoff-cancel'].disabled = false;
          if (error.status === 409) {
            session.preview = undefined;
            ui['handoff-confirm'].hidden = true;
            ui['handoff-retry'].hidden = false;
          }
          handoffStatus(error.message || '개발 요청을 보내지 못했습니다.', true);
        }
      });
    });

    for (const id of ['handoff-dialog-close', 'handoff-cancel']) {
      ui[id].addEventListener('click', () => {
        if (handoffSession?.sending) return;
        ui['handoff-dialog'].close();
      });
    }

    ui['handoff-dialog'].addEventListener('cancel', event => {
      if (handoffSession?.sending) event.preventDefault();
    });

    ui['handoff-dialog'].addEventListener('close', () => {
      const trigger = handoffSession?.trigger;
      handoffSession = undefined;
      for (const id of ['handoff-repository', 'handoff-screen', 'handoff-build', 'handoff-design', 'handoff-review-note',
        'handoff-policy-title', 'handoff-file-count']) ui[id].textContent = '';
      reviewCommands.setInlinePolicy('handoff-gherkin');
      ui['handoff-files'].replaceChildren();
      ui['handoff-result'].replaceChildren();
      ui['handoff-result'].hidden = true;
      handoffStatus('');
      (trigger?.isConnected ? trigger : ui['send-development-request']).focus({ preventScroll: true });
    });

    ui['handoff-review-open'].addEventListener('click', () => {
      const frameId = navigationState.selected;
      const record = work(frameId);
      const digest = record.draft?.digest;
      if (activity.busy || !digest || !policyCommands.approved(frameId)) return;
      const session = handoffReviewSession = { frameId, digest, sending: false, trigger: ui['handoff-review-open'] };
      reviewCommands.setInlinePolicy('handoff-review-gherkin', record.draft.source);
      ui['handoff-review-observed'].value = '';
      ui['handoff-review-frame'].hidden = true;
      ui['handoff-review-frame'].src = 'about:blank';
      ui['handoff-review-finish'].disabled = true;
      ui['handoff-review-cancel'].disabled = false;
      handoffReviewStatus('검수할 화면을 준비하고 있습니다.');
      ui['handoff-review-dialog'].showModal();
      ui['handoff-review-observed'].focus({ preventScroll: true });
      void shellCommands.perform('', async () => {
        try {
          const started = await request('/api/handoff-review-start', { frameId, digest });
          if (handoffReviewSession !== session) return;
          session.token = started.token;
          const source = reviewFrameSource(started.frame);
          if (!source) return handoffReviewStatus('검수할 화면을 찾지 못했습니다.', true);
          ui['handoff-review-frame'].src = source;
          ui['handoff-review-frame'].hidden = false;
          handoffReviewStatus('프로토타입의 동작을 확인하고 확인한 결과를 적어 주세요.');
        } catch (error) {
          if (handoffReviewSession === session) handoffReviewStatus(error.message || '검수할 화면을 열지 못했습니다.', true);
        }
      });
    });

    ui['handoff-review-observed'].addEventListener('input', () => {
      ui['handoff-review-finish'].disabled = activity.busy || Boolean(handoffReviewSession?.sending) ||
        !ui['handoff-review-observed'].value.trim();
    });

    ui['handoff-review-finish'].addEventListener('click', () => {
      const session = handoffReviewSession;
      const observed = ui['handoff-review-observed'].value.trim();
      if (!session?.token || session.sending || activity.busy || !observed || observed.length > 400) return;
      session.sending = true;
      ui['handoff-review-finish'].disabled = true;
      ui['handoff-review-cancel'].disabled = true;
      handoffReviewStatus('전달용 수동 확인을 저장하고 있습니다.');
      void shellCommands.perform('', async () => {
        try {
          workspaceState.state = await request('/api/handoff-review-finish',
            { frameId: session.frameId, digest: session.digest, token: session.token, observed });
          if (handoffReviewSession !== session) return;
          notice('전달용 프로토타입 수동 확인을 기록했습니다.');
          ui['handoff-review-dialog'].close();
        } catch (error) {
          session.sending = false;
          if (handoffReviewSession !== session) return;
          ui['handoff-review-finish'].disabled = false;
          ui['handoff-review-cancel'].disabled = false;
          handoffReviewStatus(error.message || '검수 기록을 저장하지 못했습니다.', true);
        }
      });
    });

    for (const id of ['handoff-review-dialog-close', 'handoff-review-cancel']) {
      ui[id].addEventListener('click', () => {
        if (handoffReviewSession?.sending) return;
        ui['handoff-review-dialog'].close();
      });
    }

    ui['handoff-review-dialog'].addEventListener('cancel', event => {
      if (handoffReviewSession?.sending) event.preventDefault();
    });

    ui['handoff-review-dialog'].addEventListener('close', () => {
      const trigger = handoffReviewSession?.trigger;
      handoffReviewSession = undefined;
      ui['handoff-review-frame'].src = 'about:blank';
      ui['handoff-review-frame'].hidden = true;
      reviewCommands.setInlinePolicy('handoff-review-gherkin');
      ui['handoff-review-observed'].value = '';
      ui['handoff-review-finish'].disabled = true;
      ui['handoff-review-cancel'].disabled = false;
      handoffReviewStatus('');
      (trigger?.isConnected ? trigger : ui['handoff-review-open']).focus({ preventScroll: true });
    });
  }

  return {
    developmentStatuses,
    mount,
    openDevelopmentApproval,
    openDevelopmentInbox,
    openDevelopmentRequest,
  };
}
