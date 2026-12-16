import type { Message } from '../../../../lib/policy.mjs';
import { projectUrl, reviewTimeFormat } from './canvas-context.js';
import { workspaceState } from './canvas-state.js';

type CitedSource = NonNullable<Message['sources']>[number];
type WebOptions = {
  conversationsCommands: { currentConversation: (frameId: string) => { id: string } | undefined };
};

export function createWeb({ conversationsCommands }: WebOptions) {
  const formatTime = (value: string) => {
    const when = new Date(value);
    return Number.isFinite(when.getTime()) ? reviewTimeFormat.format(when) : '';
  };

  // Server text stays text. The view fetches the saved JPEG only when its details open.
  function webEvidence(source: CitedSource, frameId: string) {
    const web = source.web && typeof source.web === 'object' ? source.web : undefined;
    const { preview } = source;
    const conversationId = conversationsCommands.currentConversation(frameId)?.id;
    return {
      identity: [frameId, conversationId ?? '', preview?.sha256 ?? '', web?.url ?? preview?.url ?? source.label].join('\n'),
      title: '웹 화면 · ' + (typeof web?.url === 'string' ? web.url : preview?.url ?? source.label),
      web: web ? { status: web.status, excerpt: web.excerpt, truncation: web.truncation, observedTime: formatTime(web.observedAt) } : undefined,
      preview: preview ? { url: preview.url, viewport: preview.viewport, status: preview.status, reason: preview.reason,
        capturedTime: formatTime(preview.capturedAt) } : undefined,
      async loadScreenshot(signal: AbortSignal) {
        if (!preview) throw new Error('스크린샷이 등록되지 않았습니다.');
        const params = new URLSearchParams({ frame: frameId, id: preview.sha256 });
        if (conversationId) params.set('conversation', conversationId);
        const response = await fetch(projectUrl('/api/dialogue-screenshot?' + params),
          { headers: { 'X-Policy-Session': String(workspaceState.requestKey) }, signal });
        if (!response.ok) throw Object.assign(new Error('missing'), { status: response.status });
        return response.blob();
      },
    };
  }

  return { webEvidence };
}
