export type AttachmentFormat = { format: string; kind: 'image' | 'document' };

const imageFormats = ['png', 'jpg', 'jpeg', 'webp'];
const documentFormats = ['txt', 'md', 'csv', 'tsv', 'json', 'yaml', 'yml', 'log', 'pdf', 'docx', 'xlsx'];

export const attachmentAccept = [...imageFormats, ...documentFormats].map(format => '.' + format).join(',');
export const attachmentLimit = 4;
export const attachmentBytes = 8 * 1024 * 1024;
export const attachmentRequestBytes = Math.ceil(attachmentBytes / 3) * 4 + 24_000;

export function attachmentFormat(name: string): AttachmentFormat | undefined {
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return;
  const format = name.slice(dot + 1).toLowerCase();
  if (imageFormats.includes(format)) return { format, kind: 'image' };
  if (documentFormats.includes(format)) return { format, kind: 'document' };
}

const canvasDocuments = ['html', 'htm', 'md', 'pdf', 'ppt', 'pptx', 'xls', 'xlsx', 'doc', 'docx'];
export const canvasFileAccept = [...imageFormats, ...canvasDocuments].map(format => '.' + format).join(',');
export function canvasFileFormat(name: string): AttachmentFormat | undefined {
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return;
  const format = name.slice(dot + 1).toLowerCase();
  if (imageFormats.includes(format)) return { format, kind: 'image' };
  if (canvasDocuments.includes(format)) return { format, kind: 'document' };
}
