import { projectUrl, reviewTimeFormat } from './canvas-context.js';
import { workspaceState } from './canvas-state.js';

export function createWeb({ conversationsCommands }) {
  const screenshotReasons = { capacity: '저장 공간 한도(프로젝트당 64개)에 도달해 이 화면은 저장하지 못했습니다.',
    storage: '이 화면은 저장하지 못했습니다.' };

  // Cited web screen: the source line stays text; the saved JPEG is fetched once, when the user opens the details.
  function webScreenshot(source, frameId) {
    const { preview } = source;
    if (preview.status !== 'saved') {
      const note = document.createElement('small');
      note.className = 'web-source-note';
      note.textContent = screenshotReasons[preview.reason] ?? '이 답변의 스크린샷은 저장되어 있지 않습니다.';
      return [note];
    }
    const details = document.createElement('details');
    details.className = 'web-screenshot';
    const summary = document.createElement('summary');
    summary.textContent = '근거 스크린샷 보기';
    const when = new Date(preview.capturedAt);
    const time = Number.isFinite(when.getTime()) ? reviewTimeFormat.format(when) : '';
    const meta = document.createElement('small');
    meta.className = 'web-screenshot-meta';
    meta.textContent = [preview.viewport.width + '×' + preview.viewport.height + ' 화면', time && time + ' 캡처'].filter(Boolean).join(' · ');
    const body = document.createElement('div');
    body.className = 'web-screenshot-body';
    const status = document.createElement('p');
    status.className = 'web-screenshot-status';
    status.setAttribute('role', 'status');
    const image = document.createElement('img');
    image.hidden = true;
    image.alt = preview.url + ' 웹 화면 스크린샷, ' + preview.viewport.width + '×' + preview.viewport.height + (time ? ', ' + time + ' 캡처' : '');
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'secondary';
    retry.textContent = '다시 불러오기';
    retry.hidden = true;
    let loading = false;
    let loaded = false;
    const load = async () => {
      if (loading || loaded) return;
      loading = true;
      retry.hidden = true;
      status.hidden = false;
      status.textContent = '스크린샷을 불러오는 중입니다.';
      try {
        const params = new URLSearchParams({ frame: frameId, id: preview.sha256 });
        const conversation = conversationsCommands.currentConversation(frameId);
        if (conversation) params.set('conversation', conversation.id);
        const response = await fetch(projectUrl('/api/dialogue-screenshot?' + params), { headers: { 'X-Policy-Session': workspaceState.requestKey } });
        if (!response.ok) throw Object.assign(new Error('missing'), { status: response.status });
        const blob = await response.blob();
        if (!details.isConnected) return;
        const url = URL.createObjectURL(new Blob([blob], { type: 'image/jpeg' }));
        const release = () => URL.revokeObjectURL(url);
        image.addEventListener('load', release, { once: true });
        image.addEventListener('error', () => { release(); loaded = false; status.hidden = false; status.textContent = '스크린샷을 표시하지 못했습니다.'; image.hidden = true; retry.hidden = false; }, { once: true });
        image.src = url;
        loaded = true;
        image.hidden = false;
        status.hidden = true;
      } catch (error) {
        status.textContent = error.status === 404
          ? '저장된 스크린샷을 찾지 못했습니다. 파일이 삭제되었거나 가져온 대화에 포함되지 않았을 수 있습니다.'
          : '스크린샷을 불러오지 못했습니다.';
        retry.hidden = false;
      } finally { loading = false; }
    };
    details.addEventListener('toggle', () => { if (details.open) void load(); });
    retry.addEventListener('click', () => void load());
    body.append(status, image, retry);
    details.append(summary, meta, body);
    return [details];
  }

  const truncationNotes = { per_source: '길이 한도로 일부만 전달됨', batch_total: '이번 요청의 전체 분량 한도로 일부만 전달됨' };

  // and opening it reads nothing from the server and never asks for a screenshot.
  function webText(web) {
    if (web.status === 'empty') {
      const note = document.createElement('small');
      note.className = 'web-source-note';
      note.textContent = '읽은 텍스트 없음';
      return [note];
    }
    if (web.status !== 'text' || typeof web.excerpt !== 'string') return [];
    const details = document.createElement('details');
    details.className = 'web-excerpt';
    const summary = document.createElement('summary');
    summary.textContent = '근거 텍스트 보기';
    const when = new Date(web.observedAt);
    const meta = document.createElement('small');
    meta.className = 'web-screenshot-meta';
    meta.textContent = [Number.isFinite(when.getTime()) && reviewTimeFormat.format(when) + ' 읽음', truncationNotes[web.truncation]]
      .filter(Boolean).join(' · ');
    const body = document.createElement('pre');
    body.className = 'web-excerpt-text';
    body.textContent = web.excerpt;
    details.append(summary, meta, body);
    return [details];
  }

  function webEvidence(source, frameId) {
    const label = document.createElement('span');
    const web = source.web && typeof source.web === 'object' ? source.web : undefined;
    label.textContent = '웹 화면 · ' + (typeof web?.url === 'string' ? web.url : source.preview?.url ?? source.label);
    return [label, ...(web ? webText(web) : []), ...(source.preview ? webScreenshot(source, frameId) : [])];
  }

  return { webEvidence };
}
