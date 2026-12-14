import type { PolicyDocument, PolicyMarkdown } from '../lib/policy-document.mjs';

export function renderPolicyDocument(container: HTMLElement, policy: PolicyDocument | PolicyMarkdown | null, source: string, level?: number): void;
