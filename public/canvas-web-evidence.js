import { projectUrl, reviewTimeFormat } from './canvas-context.js';
import { workspaceState } from './canvas-state.js';

export function createWeb({ conversationsCommands }) {
  const formatTime = value => {
    const when = new Date(value);
    return Number.isFinite(when.getTime()) ? reviewTimeFormat.format(when) : '';
  };

  // Builds typed data for the React web-evidence view. Server text stays text; the saved JPEG is fetched
  // by the view only after the user opens the details, with the conversation captured at build time.
  function webEvidence(source, frameId) {
    const web = source.web && typeof source.web === 'object' ? source.web : undefined;
    const { preview } = source;
    const conversationId = conversationsCommands.currentConversation(frameId)?.id;
    return {
      identity: [frameId, conversationId ?? '', preview?.sha256 ?? '', web?.url ?? preview?.url ?? source.label].join('\n'),
      title: '웹 화면 · ' + (typeof web?.url === 'string' ? web.url : preview?.url ?? source.label),
      web: web ? { status: web.status, excerpt: web.excerpt, truncation: web.truncation, observedTime: formatTime(web.observedAt) } : undefined,
      preview: preview ? { url: preview.url, viewport: preview.viewport, status: preview.status, reason: preview.reason,
        capturedTime: formatTime(preview.capturedAt) } : undefined,
      async loadScreenshot(signal) {
        const params = new URLSearchParams({ frame: frameId, id: preview.sha256 });
        if (conversationId) params.set('conversation', conversationId);
        const response = await fetch(projectUrl('/api/dialogue-screenshot?' + params),
          { headers: { 'X-Policy-Session': workspaceState.requestKey }, signal });
        if (!response.ok) throw Object.assign(new Error('missing'), { status: response.status });
        return response.blob();
      },
    };
  }

  return { webEvidence };
}
