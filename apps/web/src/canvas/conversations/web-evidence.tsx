import { useEffect, useRef, useState } from 'react';
import type { ScreenshotPreview, WebEvidence as WebText } from '../../../../../lib/policy-context.d.mts';

/** A fetch failure carrying the HTTP status, so 404 can be told apart from other failures. */
type ScreenshotFailure = { status?: number };

/**
 * Plain data for one cited web source. Server fields are untrusted and only ever rendered as text.
 * `identity` changes when the cited source or its conversation changes, which resets the view.
 * Time strings are preformatted by the owner (empty when the instant is invalid).
 */
export type WebEvidenceData = {
  identity: string;
  title: string;
  web?: Pick<WebText, 'status' | 'excerpt' | 'truncation'> & { observedTime: string };
  preview?: Pick<ScreenshotPreview, 'url' | 'viewport' | 'status' | 'reason'> & { capturedTime: string };
  /** Resolves the saved JPEG; must reject with `{ status }` on HTTP errors. Bound to the captured conversation. */
  loadScreenshot: (signal: AbortSignal) => Promise<Blob>;
};

const screenshotReasons: Record<string, string> = {
  capacity: '저장 공간 한도(프로젝트당 64개)에 도달해 이 화면은 저장하지 못했습니다.',
  storage: '이 화면은 저장하지 못했습니다.',
};
const truncationNotes: Record<string, string> = {
  per_source: '길이 한도로 일부만 전달됨',
  batch_total: '이번 요청의 전체 분량 한도로 일부만 전달됨',
};

type Phase = 'idle' | 'loading' | 'ready' | 'missing' | 'failed' | 'broken';
const phaseText: Partial<Record<Phase, string>> = {
  loading: '스크린샷을 불러오는 중입니다.',
  missing: '저장된 스크린샷을 찾지 못했습니다. 파일이 삭제되었거나 가져온 대화에 포함되지 않았을 수 있습니다.',
  failed: '스크린샷을 불러오지 못했습니다.',
  broken: '스크린샷을 표시하지 못했습니다.',
};

function Text({ web }: { web: NonNullable<WebEvidenceData['web']> }) {
  if (web.status === 'empty') return <small className="web-source-note">읽은 텍스트 없음</small>;
  if (web.status !== 'text' || typeof web.excerpt !== 'string') return null;
  const meta = [web.observedTime && web.observedTime + ' 읽음', truncationNotes[web.truncation]].filter(Boolean).join(' · ');
  return <details className="web-excerpt">
    <summary>근거 텍스트 보기</summary>
    <small className="web-screenshot-meta">{meta}</small>
    <pre className="web-excerpt-text">{web.excerpt}</pre>
  </details>;
}

function Screenshot({ data, preview }: { data: WebEvidenceData; preview: NonNullable<WebEvidenceData['preview']> }) {
  const [view, setView] = useState<{ phase: Phase; url?: string }>({ phase: 'idle' });
  const request = useRef<AbortController | null>(null);
  const objectUrl = useRef<string | undefined>(undefined);
  useEffect(() => () => {
    request.current?.abort();
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
  }, []);

  async function load() {
    if (request.current || objectUrl.current) return;
    const controller = new AbortController();
    request.current = controller;
    setView({ phase: 'loading' });
    try {
      const blob = await data.loadScreenshot(controller.signal);
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(new Blob([blob], { type: 'image/jpeg' }));
      objectUrl.current = url;
      setView({ phase: 'ready', url });
    } catch (caught) {
      if (controller.signal.aborted) return;
      const error = caught as ScreenshotFailure;
      setView({ phase: error?.status === 404 ? 'missing' : 'failed' });
    } finally {
      request.current = null;
    }
  }

  function imageFailed() {
    if (!objectUrl.current) return;
    URL.revokeObjectURL(objectUrl.current);
    objectUrl.current = undefined;
    setView({ phase: 'broken' });
  }

  const { phase, url } = view;
  const retryable = phase === 'missing' || phase === 'failed' || phase === 'broken';
  const meta = [`${preview.viewport.width}×${preview.viewport.height} 화면`, preview.capturedTime && preview.capturedTime + ' 캡처']
    .filter(Boolean).join(' · ');
  const time = preview.capturedTime;
  return <details className="web-screenshot" onToggle={event => { if (event.currentTarget.open) void load(); }}>
    <summary>근거 스크린샷 보기</summary>
    <small className="web-screenshot-meta">{meta}</small>
    <div className="web-screenshot-body">
      <p className="web-screenshot-status" role="status" hidden={phase === 'ready' || phase === 'idle'}>{phaseText[phase] ?? ''}</p>
      <img src={phase === 'ready' ? url : undefined} hidden={phase !== 'ready'}
        alt={`${preview.url} 웹 화면 스크린샷, ${preview.viewport.width}×${preview.viewport.height}${time ? `, ${time} 캡처` : ''}`}
        onError={imageFailed} />
      <button type="button" className="secondary" hidden={!retryable}
        onClick={() => void load()}>다시 불러오기</button>
    </div>
  </details>;
}

/** Contents of one web-source `li` (the `li` itself is rendered by the transcript). */
export function WebEvidenceView({ data }: { data: WebEvidenceData }) {
  const { preview } = data;
  return <>
    <span>{data.title}</span>
    {data.web ? <Text web={data.web} /> : null}
    {preview ? preview.status !== 'saved'
      ? <small className="web-source-note">{screenshotReasons[preview.reason ?? ''] ?? '이 답변의 스크린샷은 저장되어 있지 않습니다.'}</small>
      : <Screenshot data={data} preview={preview} /> : null}
  </>;
}
