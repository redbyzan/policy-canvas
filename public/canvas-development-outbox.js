import { copyText, formatReviewTime, projectUrl, request, ui } from './canvas-context.js';
import { workspaceState } from './canvas-state.js';
import { developmentRequestMessage } from './development-request-message.mjs';

export function createOutbox({ creationCommands, deliveryCommands }) {
  const developmentOutbox = ui['development-outbox'];
  const batchActions = ui['development-outbox-actions'];

  function screenChangeDescription(change) {
    const edit = change.elementEdit;
    if (!edit) return change.description;
    if (edit.operation === 'reset') return '‘' + edit.label + '’을 원래대로 되돌립니다.';
    if (edit.after && typeof edit.after.text === 'string' && Object.keys(edit.after.styles).length === 0 && !edit.after.childOrder && !edit.after.nearby) {
      return '‘' + edit.label + '’의 문구를 ‘' + edit.after.text + '’(으)로 변경합니다.';
    }
    return '‘' + edit.label + '’의 수정 시안을 적용합니다.';
  }

  function showDevelopmentCompletion(row, completion) {
    const panel = row.querySelector('.screen-change-outbox');
    if (!completion || !panel || panel.querySelector('.development-completion')) return;
    row.querySelector('.badge').textContent = deliveryCommands.developmentStatuses.completed;
    const evidence = document.createElement('div');
    evidence.className = 'development-completion';
    const heading = document.createElement('h3');
    heading.textContent = '구현 커밋';
    const revision = document.createElement('code');
    revision.textContent = completion.commit;
    const files = document.createElement('ul');
    for (const path of completion.files) {
      const file = document.createElement('li');
      file.textContent = path;
      files.append(file);
    }
    evidence.append(heading, revision, files);
    panel.append(evidence);
  }

  let outboxRefresh;
  let outboxSession;

  function developmentOutboxStatus(item) {
    if (item.codexContinuationPending) return '개발 승인 · Codex 알림 대기';
    return item.codexNotificationPending ? 'Codex 알림 대기' : deliveryCommands.developmentStatuses[item.status] ?? item.status;
  }

  async function refreshDevelopmentOutbox(session) {
    const list = ui['development-outbox-list'];
    const reading = () => list.querySelector(':scope > li > details[open]') || list.contains(document.activeElement);
    try {
      const result = await request('/api/development-outbox');
      if (outboxSession !== session || !developmentOutbox.open) return;
      const { codexEnabled } = result;
      const screenIds = item => (item.screens ?? [item.screen]).map(screen => screen.id);
      const requests = session.frameIds
        ? result.requests.filter(item => screenIds(item).some(id => session.frameIds.has(id))) : result.requests;
      if (reading()) {
        const entries = new Map(requests.map(item => [item.id, item]));
        for (const row of list.children) {
          const item = entries.get(row.dataset.requestId);
          if (!item) continue;
          row.querySelector('.badge').textContent = developmentOutboxStatus(item);
          showDevelopmentCompletion(row, item.completion);
        }
        return;
      }
      const connection = requests.length && !codexEnabled
        ? 'Codex 세션 연결이 필요합니다. 전송한 요청은 캔버스 수신함에서 확인할 수 있습니다.' : '';
      let description = requests.length ? connection : '저장하거나 보낸 개발 요청이 없습니다.';
      if (session.frameIds) {
        const withRequests = new Set(requests.flatMap(screenIds));
        const empty = [...session.frameIds].filter(id => !withRequests.has(id))
          .map(id => session.frameTitles.get(id) ?? id);
        description = [
          '선택한 화면 ' + session.frameIds.size + '개 · 개발 요청 ' + requests.length + '건',
          empty.length ? '요청이 없는 화면 · ' + empty.join(', ') : '',
          connection,
        ].filter(Boolean).join('\n');
      }
      ui['development-outbox-status'].textContent = description;
      ui['development-outbox-status'].hidden = !description;
      ui['development-outbox-list'].replaceChildren(...requests.map(item => {
        const row = document.createElement('li');
        row.dataset.requestId = item.id;
        const detail = document.createElement('div');
        const title = document.createElement('strong');
        title.textContent = item.title;
        const meta = document.createElement('small');
        meta.textContent = (item.screens ?? [item.screen]).map(screen => screen.title).join(', ') + ' · ' + formatReviewTime(item.sentAt) +
          (!item.current && item.status !== 'stale' ? ' · 이전 버전' : '');
        detail.append(title, meta);
        const status = document.createElement('span');
        status.className = 'badge';
        status.textContent = developmentOutboxStatus(item);
        row.append(detail, status);
        if (item.change) {
          const panel = document.createElement('details');
          panel.className = 'screen-change-outbox';
          const summary = document.createElement('summary');
          summary.textContent = '개발 작업 범위 보기';
          const description = document.createElement('p');
          description.className = 'screen-notes';
          description.textContent = screenChangeDescription(item.change);
          const scope = document.createElement('div');
          creationCommands.renderChangeScope(scope, item.change);
          panel.append(summary, description, scope);
          if (item.change.instruction) {
            const heading = document.createElement('h3');
            heading.textContent = '작업지시';
            const instruction = document.createElement('p');
            instruction.className = 'screen-notes';
            instruction.style.whiteSpace = 'pre-wrap';
            instruction.textContent = item.change.instruction;
            panel.append(heading, instruction);
          }
          if (item.status === 'draft' || item.canNotifyCodex) {
            const notifyCodex = item.status !== 'draft';
            const send = document.createElement('button');
            send.type = 'button';
            send.className = 'primary';
            send.textContent = notifyCodex ? 'Codex 세션에 알리기' : '개발 요청 보내기';
            const feedback = document.createElement('p');
            feedback.setAttribute('role', 'status');
            feedback.className = 'screen-notes';
            send.addEventListener('click', async () => {
              send.disabled = true;
              feedback.textContent = '개발 요청을 보내는 중입니다.';
              try {
                const result = await request('/api/screen-change-request-send', { requestId: item.id, version: item.version, notifyCodex });
                workspaceState.state = result.state;
                send.hidden = true;
                status.textContent = developmentOutboxStatus(result.request);
                feedback.textContent = result.request.codexNotificationPending
                  ? '연결된 Codex 세션에 알릴 준비가 됐습니다.' : '개발 요청을 수신함에 보냈습니다.';
                summary.focus();
              } catch (error) {
                feedback.textContent = error.message;
                send.disabled = false;
              }
            });
            panel.append(send, feedback);
          }
          if (item.canReviewApproval && workspaceState.project?.id) {
            const copy = document.createElement('button');
            copy.type = 'button';
            copy.className = 'secondary';
            copy.textContent = '개발 승인 요청 문구 복사';
            copy.addEventListener('click', async () => {
              try {
                await copyText(developmentRequestMessage({ projectId: workspaceState.project.id, requestId: item.id }), copy);
                copy.textContent = '복사됨';
              } catch { copy.textContent = '복사 실패 · 다시 시도'; }
            });
            panel.append(copy);
          }
          row.append(panel);
        }
        if (item.canReviewApproval || item.canSwitchToManualApproval) {
          const review = document.createElement('button');
          review.type = 'button';
          review.className = 'secondary';
          review.textContent = item.canSwitchToManualApproval ? '직접 승인으로 전환' : '개발 승인 검토';
          review.addEventListener('click', async () => {
            review.disabled = true;
            try {
              const { approvalUrl } = await request('/api/manual-development-approval-link', {
                requestId: item.id, version: item.version, switchToManual: item.canSwitchToManualApproval,
              });
              location.assign(approvalUrl);
            } catch (error) {
              const status = ui['development-outbox-status'];
              status.textContent = error.message;
              status.hidden = false;
              review.disabled = false;
            }
          });
          row.append(review);
        }
        if (item.current && item.status !== 'draft') {
          const link = document.createElement('a');
          link.href = projectUrl('/?' + new URLSearchParams({ inbox: item.id }));
          link.textContent = '수신함에서 열기';
          row.append(link);
        }
        showDevelopmentCompletion(row, item.completion);
        return row;
      }));
    } catch (error) {
      if (outboxSession !== session || !developmentOutbox.open) return;
      ui['development-outbox-status'].textContent = error.message;
      ui['development-outbox-status'].hidden = false;
    } finally {
      if (outboxSession === session && developmentOutbox.open) {
        outboxRefresh = setTimeout(() => refreshDevelopmentOutbox(session), 3000);
      }
    }
  }

  function open({ frames, openBatchAction, trigger = ui['open-development-outbox'] } = {}) {
    ui['development-outbox-title'].textContent = frames ? '선택 화면 개발 요청' : '개발지시서 전송함';
    ui['development-outbox-list'].replaceChildren();
    ui['development-outbox-status'].hidden = false;
    ui['development-outbox-status'].textContent = '전송 상태를 불러오고 있습니다.';
    batchActions.hidden = !openBatchAction;
    outboxSession = { trigger, openBatchAction,
      frameIds: frames && new Set(frames.map(frame => frame.id)),
      frameTitles: frames && new Map(frames.map(frame => [frame.id, frame.title])) };
    developmentOutbox.showModal();
    void refreshDevelopmentOutbox(outboxSession);
  }

  function mount() {
    ui['open-development-outbox'].addEventListener('click', () => open());
    ui['close-development-outbox'].addEventListener('click', () => developmentOutbox.close());

    for (const button of batchActions.querySelectorAll('button[data-batch-action]')) {
      button.addEventListener('click', () => {
        const openBatchAction = outboxSession?.openBatchAction;
        if (!openBatchAction) return;
        developmentOutbox.close();
        openBatchAction(button.dataset.batchAction);
      });
    }

    developmentOutbox.addEventListener('close', () => {
      clearTimeout(outboxRefresh);
      const trigger = outboxSession?.trigger;
      outboxSession = undefined;
      if (document.querySelector('dialog[open]')) return;
      (trigger?.checkVisibility() ? trigger : ui['project-menu-toggle']).focus({ preventScroll: true });
    });
  }

  return { mount, open, screenChangeDescription };
}
