import type { ModelOption } from './canvas-ai.mjs';
import type { ContextGrant } from './policy-context-mcp.mjs';

export function createCodexConnector(): {
  detect(force?: boolean): Promise<{ status: string; models: ModelOption[]; version?: string }>;
  turn(cwd: string, model: string, input: unknown[], schema: object, instructions: string, signal?: AbortSignal,
    context?: ContextGrant, effort?: unknown): Promise<unknown>;
};
export type CodexDevelopmentNotice = { projectId: string; requestId: string } &
  ({ approvalUrl: string } | { approvedVersion: string });
export function codexHandoffQueue(options: { cwd: string; threadId: string; remote?: string; origin: string }):
  Promise<(notice: CodexDevelopmentNotice) => Promise<void>>;
