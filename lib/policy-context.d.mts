export interface WebCapture { url: string; capturedAt: string; viewport: { width: number; height: number } }
export interface ScreenshotPreview extends WebCapture {
  sha256: string; bytes: number; status?: 'saved' | 'unavailable'; reason?: 'capacity' | 'storage';
}
/** Exact text the model read from a web page, with server-made observation facts. Page content is untrusted. */
export interface WebEvidence {
  url: string; observedAt: string; status: 'text' | 'empty'; deliveredBytes: number;
  truncation: 'none' | 'per_source' | 'batch_total'; excerpt?: string;
}
export interface ContextCitation { kind: string; label: string; version: string; web?: WebEvidence; preview?: ScreenshotPreview }
export interface ContextImage { data: string; mimeType: 'image/jpeg' }
export type VisualReason = 'visual_appearance' | 'text_missing_or_insufficient';
export type CaptureResult = { status: 'captured'; image: ContextImage; capture: WebCapture } | { status: string; message: string };
export interface ContextScope {
  size: number;
  /** True when a card supports an optional screenshot, so the screenshot tool is advertised. */
  visual: boolean;
  index(): { id: string; kind: string; label: string; version: string; summary?: string; parent?: string; selectedBase?: true; screenshotEligible?: true }[];
  read(id: unknown, valid?: () => boolean): Promise<{ error: string } | { id: string; label: string; version: string; text: string; truncated?: true;
    web?: { finalUrl: string; observedAt: string; bodyStatus: 'text' | 'empty'; deliveredBytes: number; truncation: string; screenshotEligible: boolean } }>;
  citations(ids: unknown): Promise<ContextCitation[]>;
  /** Exact JPEG bytes the model received for a citation returned by this scope. */
  screenshot(citation: ContextCitation): Buffer | undefined;
  /** One attempt per scope; the id must have been read successfully and the reason must be listed. The image is the only JPEG source. */
  capture(id: unknown, reason: unknown, valid?: () => boolean):
    Promise<{ error: string; status?: string } | { id: string; status: 'captured'; url: string; capturedAt: string; viewport: { width: number; height: number }; note: string; image: ContextImage }>;
  /** Ends external resources such as a web session; ledger data stays available for citations. */
  close(): void;
  baseRead(): boolean;
}
export interface ContextSource {
  title: string;
  base?: boolean;
  prioritizePolicy?: boolean;
  status?: string;
  current(): { version: string; text: string } | undefined;
}
export interface ContextCard {
  kind: string; label: string; version: string; base?: boolean; summary?: string; parent?: ContextCard;
  read(): Promise<{ version: string; text: string; clipped?: boolean; web?: { url: string; observedAt: string } } | { error: string } | undefined>;
  /** Optional visual observation of the page read above. A single attempt. */
  capture?(): Promise<CaptureResult>;
  close?(): void;
}
export const visualReasons: VisualReason[];
export const screenshotLimit: number;
export const contextLimits: { cards: number; reads: number; readBytes: number; totalBytes: number };
export function maskSecrets(text: string): string;
export function createContextScope(cards: ContextCard[]): ContextScope;
export function contextCards(sources: ContextSource[], root: string | undefined, project: string): Promise<ContextCard[]>;
