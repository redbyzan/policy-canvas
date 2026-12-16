type BridgeDocument = { contentHash: string | null; pageUrl: string | null };
type BridgeFrame = { id: string; artifact?: string };
type BridgeAnchor = {
  cssPath: string;
  stableId: string | null;
  stableAttributes: Record<string, string>;
  tagName: string;
  textQuote: string | null;
  strictPath?: true;
};
export type BridgeComment = { number: number; text: string; anchor: BridgeAnchor | null };
export type BridgeReview = { document: BridgeDocument; comments: BridgeComment[] };

export const bridgeReviewLimit: number;
export function parseBridgeReview(value: unknown): BridgeReview;
export function matchesBridgeDocument(document: BridgeDocument, frame: BridgeFrame, projectPath: string, origin: string): boolean;
export function bridgeReviewTarget(review: BridgeReview | undefined, comment: BridgeComment | undefined,
  frame: BridgeFrame | undefined, projectPath: string, origin: string): BridgeAnchor | null;
