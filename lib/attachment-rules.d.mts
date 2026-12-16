export type AttachmentFormat = { format: string; kind: 'image' | 'document' };
export const attachmentAccept: string;
export const attachmentLimit: number;
export const attachmentBytes: number;
export const attachmentRequestBytes: number;
export function attachmentFormat(name: string): AttachmentFormat | undefined;
export const canvasFileAccept: string;
export function canvasFileFormat(name: string): AttachmentFormat | undefined;
