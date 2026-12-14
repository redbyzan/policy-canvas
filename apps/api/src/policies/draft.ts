import type { Draft } from '../../../../lib/policy.mjs';
import type { ScreenWork } from '../workspace.js';

export function replacePolicyDraft(work: ScreenWork, draft: Draft): ScreenWork {
  if (draft.digest === work.draft?.digest) return work;
  const prior = work.draft && work.approved?.digest === work.draft.digest
    ? { draft: work.draft, approved: work.approved, review: work.review } : undefined;
  const history = work.approvalHistory ?? [];
  const archive = [prior, work.active].filter(item => item?.approved && item.draft);
  const approvalHistory = [...new Map([...history, ...archive].map(item => [item?.approved ? item.approved.digest + ':' + item.approved.at : '', item])).values()]
    .filter(item => item !== undefined);
  return { ...work, ...(approvalHistory.length ? { approvalHistory } : {}), active: prior ?? work.active,
    previous: work.draft?.source, draft, approved: null, review: null, handoffReview: undefined };
}
