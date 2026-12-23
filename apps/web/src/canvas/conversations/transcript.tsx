import { Fragment } from 'react';
import { AttachmentChip } from '../attachments/chip.tsx';
import { AssistantMessageText } from './assistant-message.tsx';
import { CopyButton } from './copy-button.tsx';
import { WebEvidenceView } from './web-evidence.tsx';

import type { TranscriptMessage, TranscriptView as TranscriptProps } from '@policy-canvas/contracts/canvas';

export type { TranscriptCopy, TranscriptMessage, TranscriptSource, TranscriptView as TranscriptProps, WebEvidenceData } from '@policy-canvas/contracts/canvas';

function Message({ item, props }: { item: TranscriptMessage; props: TranscriptProps }) {
  const { role } = item;
  const hasActions = (item.copyable && item.text) || item.time;
  return <article data-role={role} data-pending={item.pending ? '' : undefined}
    aria-label={role === 'user' ? '보낸 메시지' : undefined}>
    <div className="message-body">
      {role !== 'assistant' && item.feedback ? <b>{item.feedback}</b> : null}
      {item.attachments?.length ?
        <ul className="attachment-list sent-attachments" aria-label="보낸 첨부 파일">
          {item.attachments.map((entry, index) =>
            <AttachmentChip key={index} entry={entry} onOpen={trigger => props.openAttachment(entry, trigger)} />)}
        </ul> : null}
      {item.text ? role === 'assistant' ? <AssistantMessageText text={item.text} copy={props.copy} /> : <p>{item.text}</p> : null}
      {role === 'assistant' && item.sources?.length ? <>
        <small className="message-sources-heading">답변 근거</small>
        <ul className="message-sources" aria-label="답변에 사용한 근거">
          {item.sources.map((source, index) => source.web ?
            <li key={`${index}:${source.web.identity}`} className="web-source"><WebEvidenceView data={source.web} /></li> : <li key={index}>{source.text}</li>)}
        </ul>
      </> : null}
      {item.scope && <div role="group" aria-label="수정 범위 선택">
        <button type="button" className="secondary policy-request-link" disabled={item.scope.disabled}
          onClick={() => item.scope?.choose('single')}>선택한 곳만</button>
        {item.scope.allowAll && <button type="button" className="secondary policy-request-link" disabled={item.scope.disabled}
          onClick={() => item.scope?.choose('all')}>같은 섹션 모두 ({item.scope.count}곳)</button>}
        <button type="button" className="secondary policy-request-link" disabled={item.scope.disabled}
          onClick={() => item.scope?.choose('cancel')}>취소</button>
      </div>}
      {role === 'assistant' && item.onOpenPolicy ?
        <button type="button" className="secondary policy-request-link" onClick={item.onOpenPolicy}>동작 정책 열기</button> : null}
      {role === 'assistant' && item.onDraft ?
        <button type="button" className="secondary policy-request-link" onClick={item.onDraft}>정책 초안 작성</button> : null}
    </div>
    {hasActions ? <footer className="message-actions">
      {item.copyable && item.text ? <CopyButton text={item.text} copy={props.copy} /> : null}
      {item.time ? <time dateTime={item.time.iso}>{item.time.text}</time> : null}
    </footer> : null}
  </article>;
}

export function Transcript(props: TranscriptProps) {
  return <Fragment key={props.conversationKey}>
    {props.messages.length ?
      props.messages.map(item => <Message key={item.key} item={item} props={props} />) :
      props.intro ? <p className="intro">{props.intro}</p> : null}
  </Fragment>;
}
