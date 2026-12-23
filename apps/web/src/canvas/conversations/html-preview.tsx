import { useRef } from 'react';

export function HtmlPreview({ html }: { html: string }) {
  const sent = useRef(false);
  return <iframe className="message-html-preview" title="HTML 미리보기" src="/message-html-preview"
    sandbox="allow-scripts" referrerPolicy="no-referrer" onLoad={event => {
      const frame = event.currentTarget.contentWindow;
      if (!frame || sent.current) return;
      sent.current = true;
      // The sandbox gives the preview an opaque origin, so it cannot receive an origin-specific post.
      frame.postMessage({ type: 'policy-canvas:message-html', html }, '*');
    }} />;
}
