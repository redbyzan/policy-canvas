import type { CanvasFileReference } from './canvas-files.mjs';
import type { DocumentPreview, Upload } from './attachments.mjs';
import type { DesignEditRule } from './composer-edit.mjs';
import type { ContextGrant } from './policy-context-mcp.mjs';
import type { ScreenCatalog } from './screen-authoring.mjs';

export function createCodexConnector(): {
  detect(force?: boolean): Promise<{
    status: string;
    models: { id: string; label: string; default: boolean; reasoningEfforts: string[]; defaultReasoningEffort: string | null }[];
    version?: string;
  }>;
  collaborate(model: string, prompt: string, documentOnly?: boolean, signal?: AbortSignal, uploads?: Upload[], catalog?: ScreenCatalog, context?: ContextGrant, effort?: unknown, reference?: CanvasFileReference): Promise<{
    result: {
      reply?: unknown;
      followUp?: unknown;
      recommendedPolicyId?: unknown;
      readyToDraft?: boolean;
      proposal?: unknown;
      screen?: unknown;
      evidenceIds?: unknown;
    } | null;
    documents: DocumentPreview[];
  }>;
  workflow(model: string, prompt: string, kind: 'policy' | 'screen' | 'prototype', signal?: AbortSignal, effort?: unknown, reference?: CanvasFileReference): Promise<unknown>;
  editComposer(model: string, prompt: string, rule: DesignEditRule, signal?: AbortSignal, uploads?: Upload[], effort?: unknown): Promise<unknown>;
};
export type CodexDevelopmentNotice = { projectId: string; requestId: string } &
  ({ approvalUrl: string } | { approvedVersion: string });
export function codexHandoffQueue(options: { cwd: string; threadId: string; remote?: string; origin: string }):
  Promise<(notice: CodexDevelopmentNotice) => Promise<void>>;
