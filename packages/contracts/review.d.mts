export interface ReviewResponse {
  frame: { id: string; title: string };
  review: { title: string; source: string; digest: string; status: 'approved' } | null;
}

export function isReviewFrameId(value: unknown): value is string;
export function parseReviewResponse(value: unknown): ReviewResponse;
