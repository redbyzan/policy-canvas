export interface ReviewResponse {
  frame: { id: string; title: string };
  review: { title: string; source: string; digest: string; status: 'approved' } | null;
}

export function isReviewFrameId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9-]{1,100}$/.test(value);
}

function hasText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function fields(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : {};
}

export function parseReviewResponse(value: unknown): ReviewResponse {
  const { frame, review } = fields(value);
  const { id, title: frameTitle } = fields(frame);
  if (!isReviewFrameId(id) || !hasText(frameTitle)) throw new Error('검토 화면 정보가 올바르지 않습니다.');
  const selected = { id, title: frameTitle };
  if (review === null) return { frame: selected, review: null };

  const { status, title, source, digest } = fields(review);
  if (status !== 'approved' || !hasText(title) || !hasText(source) ||
      typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) {
    throw new Error('승인 원문 정보가 올바르지 않습니다.');
  }
  return { frame: selected, review: { title, source, digest, status } };
}
