import { useEffect, useRef, useState } from 'react';

const startupLimit = 10_000;
const navigated = '미리보기 문서가 다른 페이지로 이동해 닫았습니다.';
const failed = '미리보기 시작을 확인하지 못해 닫았습니다.';

function PreviewFrame({ html, close }: { html: string; close: (reason: string) => void }) {
  const [ready, setReady] = useState(false);
  const loads = useRef(0);
  const port = useRef<MessagePort>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    timer.current = setTimeout(() => close(failed), startupLimit);
    return () => {
      clearTimeout(timer.current);
      port.current?.close();
    };
  }, []);

  return <iframe className="message-html-preview" title="HTML 미리보기" src="/message-html-preview"
    sandbox="allow-scripts" referrerPolicy="no-referrer" data-ready={ready ? '' : undefined} onLoad={event => {
      // The first load is the trusted renderer and the second is the authored document; any later one is a new page.
      loads.current += 1;
      if (loads.current > 2) return close(navigated);
      const frame = event.currentTarget.contentWindow;
      if (loads.current !== 1 || !frame) return;
      const channel = new MessageChannel();
      port.current = channel.port1;
      channel.port1.onmessage = ({ data }) => {
        if (data === 'left') return close(navigated);
        if (data !== 'rendered') return;
        clearTimeout(timer.current);
        setReady(true);
      };
      // The sandbox gives the preview an opaque origin, so it cannot receive an origin-specific post.
      frame.postMessage({ type: 'policy-canvas:message-html', html }, '*', [channel.port2]);
    }} />;
}

export function HtmlPreview({ html }: { html: string }) {
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState('');
  if (running) return <PreviewFrame html={html} close={reason => {
    setRunning(false);
    setStatus(reason);
  }} />;

  return <>
    <pre className="message-html-source"><code>{html}</code></pre>
    <div className="message-html-run">
      <button type="button" onClick={() => {
        setStatus('');
        setRunning(true);
      }}>HTML 미리보기 실행</button>
      <span role="status">{status}</span>
    </div>
  </>;
}
