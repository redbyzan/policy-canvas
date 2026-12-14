import type { Response } from 'express';
import type { IncomingMessage } from 'node:http';

export function respond(res: Response, status: number, value: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}
export class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
export function reject(message: string, status = 422): never {
  throw new HttpError(status, message);
}
export async function json(req: IncomingMessage, limit = 24_000): Promise<Record<string, unknown>> {
  if (req.headers['content-type'] !== 'application/json') reject('JSON 요청이 필요합니다.', 415);
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const part of req) {
    size += part.length;
    if (size > limit) reject('입력이 너무 깁니다.', 413);
    chunks.push(part);
  }
  try {
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (body && typeof body === 'object' && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch { /* invalid JSON */ }
  reject('요청 내용을 확인해 주세요.', 400);
}
