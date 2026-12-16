import { createPortal } from 'react-dom';
import { Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PolicyDocument, PolicyMarkdown } from '../../../../../lib/policy-document.mjs';

import type { ParsedPolicy } from '../../../../../lib/canvas-policy-review.mjs';
export type { ParsedPolicy } from '../../../../../lib/canvas-policy-review.mjs';
type Section = PolicyDocument['sections'][number];

const Heading = ({ level, className, children }: { level: number; className: string; children: string }) => {
  const Tag = (['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const)[Math.min(Math.max(level, 1), 6) - 1] ?? 'h3';
  return <Tag className={className}>{children}</Tag>;
};

function Grid({ rows, heading }: { rows: string[][]; heading: boolean }) {
  const head = heading ? rows[0] : undefined;
  const body = heading ? rows.slice(1) : rows;
  return (
    <div className="policy-document-table"><table>
      {head && <thead><tr>{head.map((value, i) => <th scope="col" key={i}>{value}</th>)}</tr></thead>}
      <tbody>{body.map((row, r) => <tr key={r}>{row.map((value, i) => <td key={i}>{value}</td>)}</tr>)}</tbody>
    </table></div>
  );
}

function Sections({ sections, level }: { sections: readonly Section[]; level: number }) {
  return <>{sections.map((item, index) => {
    const title = item.kind === 'background' ? ['공통 조건', item.title].filter(Boolean).join(' · ') : item.title || '시나리오';
    return (
      <section className="policy-document-section" key={index}>
        <Heading level={level} className="policy-document-heading">{title}</Heading>
        {item.description ? <p>{item.description}</p> : null}
        {item.kind === 'rule' ? <Sections sections={item.sections} level={level + 1} /> : <>
          <dl className="policy-document-steps">{item.steps.map((step, i) => (
            <div key={i}><dt>{step.label}</dt><dd>
              <p>{step.text}</p>
              {step.note !== undefined && <blockquote>{step.note}</blockquote>}
              {step.table && <Grid rows={step.table} heading={false} />}
            </dd></div>
          ))}</dl>
          {item.examples.map((example, i) => <Fragment key={i}>
            <Heading level={level + 1} className="policy-document-examples">{example.title || '예시'}</Heading>
            {example.description ? <p>{example.description}</p> : null}
            <Grid rows={example.rows} heading />
          </Fragment>)}
        </>}
      </section>
    );
  })}</>;
}

/** Typed Gherkin body. All text is rendered as React text nodes (escaped). */
export function GherkinBody({ policy, source, level = 3 }: { policy: PolicyDocument | null; source: string; level?: number }) {
  if (!policy || (!policy.sections.length && !policy.description)) return source ? <p className="policy-document-text">{source}</p> : null;
  return <>
    {policy.description ? <p className="policy-document-description">{policy.description}</p> : null}
    <Sections sections={policy.sections} level={level} />
  </>;
}

/** Markdown HTML is produced by the API with raw HTML disabled and link destinations validated. */
function MarkdownBody({ policy, level }: { policy: PolicyMarkdown; level: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const html = useMemo(() => ({ __html: policy.html }), [policy.html]);
  const [blocks, setBlocks] = useState<HTMLElement[]>([]);
  useLayoutEffect(() => {
    setBlocks([...(ref.current?.querySelectorAll<HTMLElement>('[data-policy-gherkin]') ?? [])]);
  }, [html]);
  return <>
    <div className="policy-document-markdown" ref={ref} dangerouslySetInnerHTML={html} />
    {blocks.map(block => {
      const nested = policy.gherkin[Number(block.dataset.policyGherkin)];
      if (!nested || (!nested.sections.length && !nested.description)) return null;
      return createPortal(<GherkinBody policy={nested} source="" level={level + 1} />, block, block.dataset.policyGherkin);
    })}
  </>;
}

export function PolicyContent({ policy, source, level = 3 }: { policy: ParsedPolicy; source: string; level?: number }) {
  if (policy && 'html' in policy) {
    return policy.html.trim() ? <MarkdownBody policy={policy} level={level} /> : <GherkinBody policy={null} source={source} />;
  }
  return <GherkinBody policy={policy} source={source} level={level} />;
}
