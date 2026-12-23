import MarkdownIt from 'markdown-it';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { TranscriptCopy } from '@policy-canvas/contracts/canvas';
import { CopyButton } from './copy-button.tsx';
import { HtmlPreview } from './html-preview.tsx';

const markdown = new MarkdownIt({ html: false, breaks: true });

markdown.renderer.rules.link_open = (tokens, index, options, _env, renderer) => {
  tokens[index].attrSet('target', '_blank');
  tokens[index].attrSet('rel', 'noopener noreferrer');
  return renderer.renderToken(tokens, index, options);
};

markdown.renderer.rules.table_open = () => '<div class="message-markdown-table"><table>';
markdown.renderer.rules.table_close = () => '</table></div>\n';
markdown.renderer.rules.th_open = markdown.renderer.rules.td_open = (tokens, index, options, _env, renderer) => {
  const cell = tokens[index];
  const style = cell.attrGet('style');
  const alignment = typeof style === 'string' ? /^text-align:(left|center|right)$/.exec(style)?.[1] : undefined;
  if (alignment) cell.attrs = [['class', 'message-markdown-align-' + alignment]];
  return renderer.renderToken(tokens, index, options);
};

for (const rule of ['fence', 'code_block'] as const) {
  const render = markdown.renderer.rules[rule]!;
  markdown.renderer.rules[rule] = (tokens, index, options, env, renderer) => {
    const block = render(tokens, index, options, env, renderer);
    if (!Array.isArray(env?.code)) return block;
    env.code.push(tokens[index].content);
    return '<div class="message-code-block"><div class="message-code-actions" data-code-copy></div>' +
      block + '</div>\n';
  };
}

type MarkdownPart = { kind: 'markdown'; html: string; code: string[] };
type MessagePart = MarkdownPart | { kind: 'preview'; html: string };

function messageParts(text: string): MessagePart[] {
  if (/^\s*(?:<!doctype\s+html\s*>|<html[\s>])/i.test(text)) {
    return [{ kind: 'preview', html: text }];
  }

  const env = {};
  const tokens = markdown.parse(text, env);
  const lines = text.split(/\r\n?|\n/);
  const parts: MessagePart[] = [];
  let start = 0;
  function appendMarkdown(end: number) {
    if (end > start) {
      const code: string[] = [];
      const html = markdown.renderer.render(tokens.slice(start, end), markdown.options, { ...env, code });
      parts.push({ kind: 'markdown', html, code });
    }
  }

  for (const [index, token] of tokens.entries()) {
    if (token.type !== 'fence' || token.level !== 0 || !/^html(?:\s|$)/i.test(token.info.trim()) ||
        !token.content.trim() || !token.map) continue;
    const [firstLine, endLine] = token.map;
    const closing = /^ {0,3}(`+|~+)[ \t]*$/.exec(lines[endLine - 1])?.[1];
    if (endLine <= firstLine + 1 || !closing?.startsWith(token.markup)) continue;

    appendMarkdown(index);
    parts.push({ kind: 'preview', html: token.content });
    start = index + 1;
  }
  appendMarkdown(tokens.length);
  return parts;
}

function MarkdownPartView({ part, copy }: { part: MarkdownPart; copy: TranscriptCopy }) {
  const ref = useRef<HTMLDivElement>(null);
  const html = useMemo(() => ({ __html: part.html }), [part.html]);
  const [slots, setSlots] = useState<HTMLElement[]>([]);
  useLayoutEffect(() => {
    setSlots([...(ref.current?.querySelectorAll<HTMLElement>('[data-code-copy]') ?? [])]);
  }, [html]);

  return <>
    <div className="message-markdown" ref={ref} dangerouslySetInnerHTML={html} />
    {slots.map((slot, index) => {
      const text = part.code[index];
      return text === undefined ? null : createPortal(<CopyButton kind="code" text={text} copy={copy} />, slot, index);
    })}
  </>;
}

export function AssistantMessageText({ text, copy }: { text: string; copy: TranscriptCopy }) {
  const parts = useMemo(() => messageParts(text), [text]);
  return parts.map((part, index) => part.kind === 'preview'
    ? <div className="message-html-block" key={index + ':' + part.html}>
      <div className="message-code-actions"><CopyButton kind="code" text={part.html} copy={copy} /></div>
      <HtmlPreview html={part.html} />
    </div>
    : <MarkdownPartView key={index} part={part} copy={copy} />);
}
