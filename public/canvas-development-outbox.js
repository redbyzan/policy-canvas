import { copyText, formatReviewTime, projectUrl, request, ui } from './canvas-context.js';
import { workspaceState } from './canvas-state.js';
import { developmentRequestMessage } from './development-request-message.mjs';
import { mountDevelopmentOutboxView } from './canvas-react/canvas.js';

export function createOutbox({ creationCommands, deliveryCommands }) {
  const developmentOutbox = ui['development-outbox'];
  let outboxRefresh;
  let outboxSession;
  let view;

  function screenChangeDescription(change) {
    const edit = change.elementEdit;
    if (!edit) return change.description;
    if (edit.operation === 'reset') return '‘' + edit.label + '’을 원래대로 되돌립니다.';
    if (edit.after && typeof edit.after.text === 'string' && Object.keys(edit.after.styles).length === 0 && !edit.after.childOrder && !edit.after.nearby) {
      return '‘' + edit.label + '’의 문구를 ‘' + edit.after.text + '’(으)로 변경합니다.';
    }
    return '‘' + edit.label + '’의 수정 시안을 적용합니다.';
  }

  function developmentOutboxStatus(item) {
    if (item.codexContinuationPending) return '개발 승인 · Codex 알림 대기';
    return item.codexNotificationPending ? 'Codex 알림 대기' : deliveryCommands.developmentStatuses[item.status] ?? item.status;
  }

  const screens = item => item.screens ?? [item.screen];
  const active = session => outboxSession === session && developmentOutbox.open;

  function description(requests, session, codexEnabled) {
    const connection = requests.length && !codexEnabled
      ? 'Codex 세션 연결이 필요합니다. 전송한 요청은 캔버스 수신함에서 확인할 수 있습니다.' : '';
    if (!session.frameIds) return requests.length ? connection : '저장하거나 보낸 개발 요청이 없습니다.';
    const used = new Set(requests.flatMap(item => screens(item).map(screen => screen.id)));
    const empty = [...session.frameIds].filter(id => !used.has(id)).map(id => session.frameTitles.get(id) ?? id);
    return [
      '선택한 화면 ' + session.frameIds.size + '개 · 개발 요청 ' + requests.length + '건',
      empty.length ? '요청이 없는 화면 · ' + empty.join(', ') : '',
      connection,
    ].filter(Boolean).join('\n');
  }

  function rowStatus(item) {
    return { status: developmentOutboxStatus(item), completion: item.completion };
  }

  async function send(item, session) {
    const result = await request('/api/screen-change-request-send', {
      requestId: item.id, version: item.version, notifyCodex: item.status !== 'draft',
    });
    workspaceState.state = result.state;
    if (active(session)) view.updateRows(new Map([[item.id, rowStatus(result.request)]]));
    return result.request.codexNotificationPending
      ? '연결된 Codex 세션에 알릴 준비가 됐습니다.' : '개발 요청을 수신함에 보냈습니다.';
  }

  async function review(item, session) {
    try {
      const { approvalUrl } = await request('/api/manual-development-approval-link', {
        requestId: item.id, version: item.version, switchToManual: item.canSwitchToManualApproval,
      });
      location.assign(approvalUrl);
    } catch (error) {
      if (active(session)) view.set({ status: error.message });
    }
  }

  function rowFor(item, session) {
    const { id, title, change } = item;
    const projectId = workspaceState.project?.id;
    return {
      id, title, ...rowStatus(item),
      meta: screens(item).map(screen => screen.title).join(', ') + ' · ' + formatReviewTime(item.sentAt) +
        (!item.current && item.status !== 'stale' ? ' · 이전 버전' : ''),
      change: change && {
        description: screenChangeDescription(change), instruction: change.instruction,
        renderScope: element => creationCommands.renderChangeScope(element, change),
        send: item.status === 'draft' || item.canNotifyCodex ? {
          label: item.status === 'draft' ? '개발 요청 보내기' : 'Codex 세션에 알리기',
          run: () => send(item, session),
        } : undefined,
        copy: item.canReviewApproval && projectId
          ? trigger => copyText(developmentRequestMessage({ projectId, requestId: id }), trigger) : undefined,
      },
      review: item.canReviewApproval || item.canSwitchToManualApproval ? {
        label: item.canSwitchToManualApproval ? '직접 승인으로 전환' : '개발 승인 검토',
        run: () => review(item, session),
      } : undefined,
      inboxUrl: item.current && item.status !== 'draft' ? projectUrl('/?' + new URLSearchParams({ inbox: id })) : undefined,
    };
  }

  async function refreshDevelopmentOutbox(session) {
    try {
      const result = await request('/api/development-outbox');
      if (!active(session)) return;
      const requests = session.frameIds
        ? result.requests.filter(item => screens(item).some(screen => session.frameIds.has(screen.id))) : result.requests;
      if (view.isReading()) {
        view.updateRows(new Map(requests.map(item => [item.id, rowStatus(item)])));
        return;
      }
      view.set({ status: description(requests, session, result.codexEnabled), rows: requests.map(item => rowFor(item, session)) });
    } catch (error) {
      if (active(session)) view.set({ status: error.message });
    } finally {
      if (active(session)) outboxRefresh = setTimeout(() => refreshDevelopmentOutbox(session), 3000);
    }
  }

  function open({ frames, openBatchAction, trigger = ui['open-development-outbox'] } = {}) {
    clearTimeout(outboxRefresh);
    const session = { trigger, openBatchAction,
      frameIds: frames && new Set(frames.map(frame => frame.id)),
      frameTitles: frames && new Map(frames.map(frame => [frame.id, frame.title])) };
    outboxSession = session;
    view.set({ title: frames ? '선택 화면 개발 요청' : '개발지시서 전송함', rows: [],
      status: '전송 상태를 불러오고 있습니다.', batch: Boolean(openBatchAction) });
    if (!developmentOutbox.open) developmentOutbox.showModal();
    void refreshDevelopmentOutbox(session);
  }

  function mount() {
    view = mountDevelopmentOutboxView(developmentOutbox, action => {
      const openBatchAction = outboxSession?.openBatchAction;
      if (!openBatchAction) return;
      developmentOutbox.close();
      openBatchAction(action);
    });

    ui['open-development-outbox'].addEventListener('click', () => open());
    developmentOutbox.addEventListener('close', () => {
      if (developmentOutbox.open) return;
      clearTimeout(outboxRefresh);
      const trigger = outboxSession?.trigger;
      outboxSession = undefined;
      if (document.querySelector('dialog[open]')) return;
      (trigger?.checkVisibility() ? trigger : ui['project-menu-toggle']).focus({ preventScroll: true });
    });
  }

  return { mount, open, screenChangeDescription };
}
