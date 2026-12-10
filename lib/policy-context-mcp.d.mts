import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ContextScope } from './policy-context.mjs';

export const contextServer: string;
export const contextTools: string[];
export const contextPath: string;
export interface ContextGrant {
  server: string; tools: string[]; url: string; headers: { Authorization: string }; close(): void;
}
export function createContextMcp(origin: string, isCurrent: () => boolean): {
  open(prefix: string, scope: ContextScope, signal: AbortSignal): ContextGrant;
  handle(req: IncomingMessage, res: ServerResponse): Promise<void>;
};
