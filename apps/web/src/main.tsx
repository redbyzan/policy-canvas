import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { isReviewFrameId, parseReviewResponse, type ReviewResponse } from '@policy-canvas/contracts';
import type { PolicyDocument } from '../../../lib/policy-document.mjs';
import { renderPolicyDocument } from '../../../public/policy-document.js';
import './review.css';

const projectPath = window.location.pathname.replace(/\/review-pilot$/, '');
const requestedScreen = new URLSearchParams(window.location.search).get('screen');
const screen = isReviewFrameId(requestedScreen) ? requestedScreen : null;

function legacyHref(id: string): string {
  return `${projectPath}/?screen=${encodeURIComponent(id)}`;
}

function PolicyContents({ policy, source }: { policy: PolicyDocument | null; source: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (ref.current) renderPolicyDocument(ref.current, policy, source, 4); }, [policy, source]);
  return <div ref={ref} className="policy-document-content" />;
}

function App() {
  const [data, setData] = useState<(ReviewResponse & { document: PolicyDocument | null }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(screen));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!screen) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    fetch(projectPath + '/api/review-pilot?view=document&screen=' + encodeURIComponent(screen), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) throw new Error(response.status === 404
        ? '이 화면을 찾지 못했습니다. 작업 화면에서 대상을 다시 선택해 주세요.'
        : '잠시 후 다시 시도해 주세요.');
      const raw = await response.json();
      const result = parseReviewResponse(raw);
      if (result.frame.id !== screen) throw new Error('작업 화면 정보가 일치하지 않습니다.');
      return { ...result, document: raw.document ?? null };
    }).then((result) => {
      if (!controller.signal.aborted) setData(result);
    })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        setError(reason instanceof TypeError ? '연결을 확인한 뒤 다시 시도해 주세요.'
          : reason instanceof Error ? reason.message : '승인 정책을 불러오지 못했습니다.');
      }).finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [attempt]);

  const back = screen ? legacyHref(screen) : projectPath + '/';
  return <div className="review-shell">
    <header className="top review-top">
      <a className="identity" href={back} aria-label="정책 캔버스로 돌아가기">
        <span className="mark" aria-hidden="true"><i /><i /><i /></span>정책 캔버스
      </a>
      <span className="project-label">승인 정책 검수</span>
    </header>
    <main className="review-main" aria-labelledby="review-heading">
      <div className="review-heading">
        <div><p className="eyebrow">읽기 전용 검수</p><h1 id="review-heading">승인된 정책</h1></div>
        <a className="secondary review-back" href={back}>캔버스로 돌아가기</a>
      </div>
      {!screen ? <section className="review-state" role="status">
        <h2>검수할 작업 화면이 없습니다</h2>
        <p>기존 작업 화면에서 승인한 정책의 검수 링크를 다시 여세요.</p>
        <a className="primary review-link" href={projectPath + '/'}>작업 화면 열기</a>
      </section> : loading && !data ? <p className="review-state" role="status">승인 정책을 불러오는 중입니다…</p>
        : error ? <section className="review-state review-error" role="alert">
          <h2>정책을 불러오지 못했습니다</h2><p>{error}</p>
          <button className="secondary" type="button" onClick={() => setAttempt((n) => n + 1)}>다시 시도</button>
        </section>
        : data ? <>
          <section className="review-target" aria-labelledby="target-heading">
            <p className="eyebrow" id="target-heading">작업 대상</p>
            <h2>{data.frame.title}</h2>
          </section>
          {!data.review ? <section className="review-state" role="status">
            <h2>승인된 정책이 없습니다</h2><p>이 화면에 표시할 승인 정책을 찾지 못했습니다.</p>
          </section> : <article className="review-policy">
            <header className="review-policy-heading">
              <div><p className="eyebrow">정책</p><h2>{data.review.title}</h2></div>
              <span className="badge">승인됨</span>
            </header>
            <section className="review-source" aria-labelledby="source-heading">
              <h3 id="source-heading">정책 내용</h3>
              <PolicyContents policy={data.document} source={data.review.source} />
            </section>
          </article>}
        </> : null}
    </main>
  </div>;
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
