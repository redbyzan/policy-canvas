import type { PolicyDocument, PolicyMarkdown } from '../lib/policy-document.mjs';
import type { PolicyStory } from '../lib/policy-story.mjs';

export function renderPolicyDocument(container: HTMLElement, policy: PolicyDocument | PolicyMarkdown | null, source: string, level?: number): void;
export function renderPolicyStory(container: HTMLElement, story?: PolicyStory | null): void;
