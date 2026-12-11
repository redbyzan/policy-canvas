import type { Attachment } from './policy.mjs';

export interface Upload extends Attachment {
  format: string;
  bytes: Buffer;
}

export interface DocumentPreview {
  name: string;
  text: string;
  truncated: boolean;
}

export const attachmentRequestBytes: number;
export function readUploads(value: unknown, formatFor?: (name: string) => Pick<Upload, 'format' | 'kind'> | undefined): Upload[];
export function attachmentInputs(uploads: Upload[], directory: string, signal?: AbortSignal): Promise<{
  images: { type: 'localImage'; path: string }[];
  documents: DocumentPreview[];
}>;
