import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import type { PolicyStory } from '../../../../../lib/policy-story.mjs';
import { PolicyContent, type ParsedPolicy } from './document.tsx';

const roots = new WeakMap<HTMLElement, Root>();

function render(container: HTMLElement, children: ReactNode) {
  let root = roots.get(container);
  if (!root) {
    root = createRoot(container);
    roots.set(container, root);
  }
  const view = root;
  flushSync(() => view.render(children));
}

export function renderPolicyDocument(container: HTMLElement, policy: ParsedPolicy, source: string, level = 3) {
  render(container, <PolicyContent policy={policy} source={source} level={level} />);
}

export function PolicyStoryFacts({ story }: { story?: PolicyStory | null }) {
  if (!story) return null;
  return <>
    <div><dt>사용자</dt><dd>{story.actor}</dd></div>
    <div><dt>목표</dt><dd>{story.goal}</dd></div>
    <div><dt>사용자 가치</dt><dd>{story.value}</dd></div>
  </>;
}

export function renderPolicyStory(container: HTMLElement, story?: PolicyStory | null) {
  render(container, <PolicyStoryFacts story={story} />);
}
