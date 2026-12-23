import { useEffect, useRef, useState } from 'react';
import type { TranscriptCopy } from '@policy-canvas/contracts/canvas';

export function CopyButton({ text, copy, kind = 'message' }: { text: string; copy: TranscriptCopy; kind?: 'message' | 'code' }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const code = kind === 'code';
  const label = code ? '코드 복사' : '메시지 복사';
  useEffect(() => () => clearTimeout(timer.current), []);

  async function click(button: HTMLButtonElement) {
    try {
      await copy.copy(text, button);
      if (!button.isConnected) return;
      setCopied(true);
      copy.setStatus(code ? '코드를 복사했습니다.' : '메시지를 복사했습니다.');
      clearTimeout(timer.current);
      timer.current = setTimeout(() => { setCopied(false); copy.setStatus(''); }, 2000);
    } catch {
      if (!button.isConnected) return;
      clearTimeout(timer.current);
      setCopied(false);
      copy.setStatus('');
      copy.fail(code ? '코드를 복사하지 못했습니다.' : '메시지를 복사하지 못했습니다.');
    }
  }

  return <button type="button" className={code ? 'message-code-copy' : 'message-copy'} aria-label={label} title={label}
    data-copied={copied ? '' : undefined} onClick={event => void click(event.currentTarget)}>
    {code ? copied ? '복사됨' : label : null}
  </button>;
}
