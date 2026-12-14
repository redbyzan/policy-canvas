import type { CanvasFile } from '../../../../lib/canvas-files.mjs';
import type { Conversation, Workspace } from '../workspace.js';
import { encodeAttachment } from './attachment-encoding.js';

type Rules = {
  accept: string;
  limit: number;
  bytes: number;
  format: (name: string) => unknown;
};

type Upload = Awaited<ReturnType<typeof encodeAttachment>>;
type Placement = { x?: number; y?: number };

type Host = {
  picker: HTMLInputElement;
  uploadButton: HTMLElement;
  emptyState: HTMLElement;
  board: HTMLIFrameElement;
  rules: Rules;
  canUpload: () => boolean;
  canStartDraft: (id: string) => boolean;
  perform: (text: string, action: () => Promise<void>) => Promise<void>;
  uploadFiles: (input: Placement & { files: Upload[] }) => Promise<{ state: Workspace; files: CanvasFile[] }>;
  createDraft: (id: string, purpose: string) => Promise<{
    state: { conversations: Record<string, Conversation> };
    conversationId: string;
  }>;
  setState: (state: Workspace) => void;
  boardAction: (type: string, detail?: Record<string, unknown>) => void;
  notice: (text: string, error?: boolean) => void;
  openConversation: (entry: Conversation) => void;
};

export function setupCanvasFiles(host: Host) {
  const { picker, rules } = host;
  picker.accept = rules.accept;
  host.uploadButton.addEventListener('click', () => picker.click());
  picker.addEventListener('change', () => {
    const files = Array.from(picker.files ?? []);
    picker.value = '';
    if (files.length) host.boardAction('workspace:place-files', { files });
  });
  host.emptyState.addEventListener('dragover', event => {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  });
  host.emptyState.addEventListener('drop', event => {
    if (!event.dataTransfer?.files.length) return;
    event.preventDefault();
    const bounds = host.board.getBoundingClientRect();
    host.boardAction('workspace:place-files', { files: Array.from(event.dataTransfer.files),
      x: event.clientX - bounds.left, y: event.clientY - bounds.top });
  });

  return {
    upload({ files, x, y }: Placement & { files: File[] }) {
      if (!host.canUpload() || !Array.isArray(files) || !files.length) return;
      if (files.length > rules.limit || files.reduce((sum, file) => sum + file.size, 0) > rules.bytes) {
        host.notice('한 번에 파일 4개, 합계 8MB까지 올릴 수 있습니다.', true);
        return;
      }
      if (files.some(file => !(file instanceof File) || !file.size || !rules.format(file.name))) {
        host.notice('HTML, 이미지, PDF, Markdown, PowerPoint, Excel 또는 Word 파일을 선택해 주세요.', true);
        return;
      }
      void host.perform('파일 미리보기를 만들고 있습니다.', async () => {
        const uploads = await Promise.all(files.map(file => encodeAttachment({ file, name: file.name })));
        const result = await host.uploadFiles({ files: uploads, x, y });
        host.setState(result.state);
        host.boardAction('workspace:canvas-files', { files: result.files });
        host.emptyState.hidden = true;
        host.notice('캔버스에 파일을 올렸습니다.');
      });
    },
    startDraft(id: string, purpose: string) {
      if (!host.canStartDraft(id)) return;
      void host.perform('참고 파일을 작업에 연결하고 있습니다.', async () => {
        const result = await host.createDraft(id, purpose);
        const entry = result.state.conversations[result.conversationId];
        if (!entry) throw new Error('참고 파일을 연결한 대화를 찾지 못했습니다.');
        host.openConversation(entry);
      });
    },
  };
}
