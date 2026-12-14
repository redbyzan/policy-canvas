import { hash } from '../../../../lib/policy.mjs';
import type { Message } from '../../../../lib/policy.mjs';
import type { PolicyAuthoring, ScreenWork } from '../workspace.js';

export const maxRequirements = 40;
const syntheticRequest = '지금까지 정한 내용으로 정책 초안을 작성해 주세요.';

export const snapshotDigest = (parts: unknown) => hash(JSON.stringify(parts));

/** Only role:user messages count as commitments; assistant restatements and the synthetic button text never do. */
export function previousQuestion(message?: Message) {
  return message?.role === 'assistant' && message.text.trimEnd().endsWith('?') ? message.text.trim().slice(0, 500) : undefined;
}

export function userRequirements(history: Message[], at = new Date().toISOString()) {
  return history.reduce<NonNullable<PolicyAuthoring['requirements']>>((requirements, item, index) =>
    item.role === 'user' ? appendRequirement(requirements, item.text, item.createdAt ?? at, previousQuestion(history[index - 1])) : requirements, []);
}

export function appendRequirement(list: PolicyAuthoring['requirements'], text: string, at: string, question?: string) {
  const trimmed = text.trim();
  const previous = list?.at(-1);
  if (!trimmed || trimmed === syntheticRequest || (previous?.text === trimmed && previous.question === question)) return list ?? [];
  const next = [...(list ?? []), { text: trimmed.slice(0, 3500), at, ...(question && { question }) }];
  // Keep the oldest decisions and the latest ones when the bound is exceeded.
  return next.length > maxRequirements ? [...next.slice(0, 8), ...next.slice(-(maxRequirements - 8))] : next;
}

export function normalizeOpenQuestions(value: unknown) {
  if (!Array.isArray(value)) return undefined;
  const items = value.filter((item): item is string => typeof item === 'string' && !/https?:\/\//i.test(item))
    .map(item => item.replace(/\s+/g, ' ').trim().slice(0, 200)).filter(Boolean).slice(0, 5);
  return items.length ? items : undefined;
}

/** replacePolicyDraft archives approved versions only; an unapproved source is kept here before replacement. */
export function archiveUnapprovedDraft(work: ScreenWork, at: string): ScreenWork {
  if (!work.draft || work.approved?.digest === work.draft.digest) return work;
  const draftRevisions = [...(work.draftRevisions ?? []), { draft: work.draft, at }].slice(-20);
  return { ...work, draftRevisions };
}

export function authoringInstructions(authoring: PolicyAuthoring, action?: 'create' | 'revise') {
  return {
    action: action ?? null,
    // Authoritative user statements; the dialogue window below may have dropped the older ones.
    userRequirements: (authoring.requirements ?? []).map(item => item.text),
    clarificationAnswers: (authoring.requirements ?? []).flatMap(item =>
      item.question ? [{ question: item.question, answer: item.text }] : []),
    designIntent: authoring.designIntent ?? [],
    designSnapshot: authoring.snapshotDigest ? { ...authoring.design, digest: authoring.snapshotDigest } : null,
    pendingQuestion: authoring.pending?.question ?? null,
  };
}
