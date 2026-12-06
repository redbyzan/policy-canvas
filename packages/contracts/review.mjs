export const isReviewFrameId = value => typeof value === 'string' && /^[a-z0-9-]{1,100}$/.test(value);
const hasText = value => typeof value === 'string' && value.trim().length > 0;

export function parseReviewResponse(value) {
  const { frame, review } = value ?? {};
  if (!isReviewFrameId(frame?.id) || !hasText(frame?.title)) throw new Error('검토 화면 정보가 올바르지 않습니다.');
  const selected = { id: frame.id, title: frame.title };
  if (review === null) return { frame: selected, review: null };
  if (review?.status !== 'approved' || !hasText(review.title) || !hasText(review.source) ||
      typeof review.digest !== 'string' || !/^[a-f0-9]{64}$/.test(review.digest)) {
    throw new Error('승인 원문 정보가 올바르지 않습니다.');
  }
  const { title, source, digest, status } = review;
  return { frame: selected, review: { title, source, digest, status } };
}
