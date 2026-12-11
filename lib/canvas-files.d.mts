import type { Upload } from './attachments.mjs';

export interface CanvasFile {
  id: string;
  name: string;
  format: string;
  x: number;
  y: number;
  preview: 'html' | 'image' | 'pages';
  pages?: number;
}
export interface CanvasFileReference { name: string; text?: string; image?: string }
type Pending = { upload: Upload; x: number; y: number };
export function parseCanvasFiles(items: unknown, x: unknown, y: unknown): Pending[];
export function storeCanvasFiles(root: string, pending: Pending[], commit: (files: CanvasFile[]) => void, signal?: AbortSignal): Promise<CanvasFile[]>;
export function readCanvasPreview(root: string, file: CanvasFile, page: number, signal?: AbortSignal): Promise<{ type: string; data: Buffer }>;
export function canvasFileReference(root: string, file: CanvasFile, signal?: AbortSignal): Promise<CanvasFileReference>;
