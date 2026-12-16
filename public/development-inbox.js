import { developmentBriefText } from './development-request-message.mjs';
import { attachmentBytes } from './attachment-rules.mjs';
import { encodeAttachment } from './attachment-encoding.js';
import { mountDevelopmentInboxView } from './canvas-react/canvas.js';

export function mountDevelopmentInbox({ ui, request, projectUrl, statuses }) {
  const dialog = ui['development-inbox'];
  let opened;
  let loading;

  const view = mountDevelopmentInboxView(dialog, {
    select: id => { void load(id); },
    fileUrl: (request, file) => projectUrl('/development-evidence?' + new URLSearchParams({ request, file })),
    attach: (input, form) => { void attach(input, form); },
  });

  async function load(requestId) {
    const token = loading = {};
    opened = undefined;
    view.set({ selected: requestId, detail: undefined, status: '개발 요청을 불러오고 있습니다.', feedback: '', attaching: false });
    try {
      const { request: entry, brief, version } = await request('/api/development-requests?' + new URLSearchParams({ id: requestId }));
      if (loading !== token || !dialog.open) return;
      opened = { id: entry.id, version };
      view.set({
        status: '',
        detail: {
          id: entry.id,
          label: statuses[entry.status] ?? entry.status,
          instruction: brief.change?.instruction ?? '',
          showSource: Boolean(brief.gherkin || brief.change?.description),
          source: brief.batch ? developmentBriefText(brief) : brief.gherkin || brief.change?.description || '',
          files: entry.evidence ?? [],
        },
      });
    } catch (error) {
      if (loading === token && dialog.open) view.set({ status: error.message });
    }
  }

  async function open(requestId) {
    const token = loading = {};
    opened = undefined;
    view.set({ requests: [], selected: '', detail: undefined, status: '수신함을 불러오고 있습니다.', feedback: '', attaching: false });
    if (!dialog.open) dialog.showModal();
    try {
      const { requests } = await request('/api/development-requests');
      if (loading !== token || !dialog.open) return;
      if (!requests.length) {
        view.set({ status: '받은 개발 요청이 없습니다.' });
        return;
      }
      view.set({ requests });
      if (requestId && !requests.some(entry => entry.id === requestId)) {
        view.set({ status: '이 프로젝트의 수신함에서 개발 요청을 찾지 못했습니다.' });
        return;
      }
      await load(requestId ?? requests[0].id);
    } catch (error) {
      if (loading === token && dialog.open) view.set({ status: error.message });
    }
  }

  async function attach({ path, file }, form) {
    const target = opened;
    const active = () => dialog.open && opened === target;
    if (!target || !active() || view.get().attaching) return;
    if (!path && !file) {
      view.set({ feedback: '파일 경로를 입력하거나 파일을 선택해 주세요.' });
      return;
    }
    if (file && file.size > attachmentBytes) {
      view.set({ feedback: '8MB 이하의 파일을 선택해 주세요.' });
      return;
    }
    view.set({ attaching: true, feedback: '검수 자료를 첨부하고 있습니다.' });
    try {
      const input = file ? { file: await encodeAttachment({ file, name: file.name }).catch(() => {
        throw new Error('선택한 파일을 읽을 수 없습니다.');
      }) } : { path };
      const data = await request('/api/development-evidence', { requestId: target.id, version: target.version, ...input });
      if (!active()) return;
      form.reset();
      view.set({ detail: { ...view.get().detail, files: data.evidence }, feedback: '검수 자료를 첨부했습니다.' });
    } catch (error) {
      if (active()) view.set({ feedback: error.message });
    } finally {
      if (active()) view.set({ attaching: false });
    }
  }

  ui['open-development-inbox'].addEventListener('click', () => void open());
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    loading = opened = undefined;
    ui['project-menu-toggle'].focus({ preventScroll: true });
  });

  return open;
}
