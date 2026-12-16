import { developmentBriefText } from './development-request-message.mjs';
import { attachmentBytes } from './attachment-rules.mjs';
import { encodeAttachment } from './attachment-encoding.js';
import { mountDevelopmentInboxView } from './canvas-react/canvas.js';

import type { DevelopmentBrief, DevelopmentEvidence } from '../workspace.js';
import type { projectUrl as ProjectUrl, request as Request, ui as Ui } from './canvas-context.js';

type Options = {
  ui: typeof Ui;
  request: typeof Request;
  projectUrl: typeof ProjectUrl;
  statuses: Record<string, string>;
};
/** The inbox entry the detail endpoint returns next to the brief. */
type InboxEntry = { id: string; status: string; evidence?: DevelopmentEvidence[] };
type InboxDetail = { request: InboxEntry; brief: DevelopmentBrief; version: string };
type Opened = { id: string; version: string };

export function mountDevelopmentInbox({ ui, request, projectUrl, statuses }: Options) {
  const dialog = ui['development-inbox'] as HTMLDialogElement;
  let opened: Opened | undefined;
  let loading: object | undefined;

  const view = mountDevelopmentInboxView(dialog, {
    select: id => { void load(id); },
    fileUrl: (requestId, file) => projectUrl('/development-evidence?' + new URLSearchParams({ request: requestId, file })),
    attach: (input, form) => { void attach(input, form); },
  });

  async function load(requestId: string) {
    const token = loading = {};
    opened = undefined;
    view.set({ selected: requestId, detail: undefined, status: '개발 요청을 불러오고 있습니다.', feedback: '', attaching: false });
    try {
      const { request: entry, brief, version } = await request<InboxDetail>('/api/development-requests?' + new URLSearchParams({ id: requestId }));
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
      if (loading === token && dialog.open) view.set({ status: (error as Error).message });
    }
  }

  async function open(requestId?: string) {
    const token = loading = {};
    opened = undefined;
    view.set({ requests: [], selected: '', detail: undefined, status: '수신함을 불러오고 있습니다.', feedback: '', attaching: false });
    if (!dialog.open) dialog.showModal();
    try {
      const { requests } = await request<{ requests: { id: string; title: string }[] }>('/api/development-requests');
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
      await load(requestId ?? requests[0]!.id);
    } catch (error) {
      if (loading === token && dialog.open) view.set({ status: (error as Error).message });
    }
  }

  async function attach({ path, file }: { path: string; file?: File }, form: HTMLFormElement) {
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
      const data = await request<{ evidence: DevelopmentEvidence[] }>('/api/development-evidence',
        { requestId: target.id, version: target.version, ...input });
      if (!active()) return;
      form.reset();
      view.set({ detail: { ...view.get().detail!, files: data.evidence }, feedback: '검수 자료를 첨부했습니다.' });
    } catch (error) {
      if (active()) view.set({ feedback: (error as Error).message });
    } finally {
      if (active()) view.set({ attaching: false });
    }
  }

  ui['open-development-inbox']!.addEventListener('click', () => void open());
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    loading = opened = undefined;
    ui['project-menu-toggle']!.focus({ preventScroll: true });
  });

  return open;
}
