import type { DocumentPreview, Upload } from './attachments.mjs';
import type { DesignEditRule } from './composer-edit.mjs';

export function createCodexConnector(): {
  detect(force?: boolean): Promise<{
    status: string;
    models: { id: string; label: string; default: boolean }[];
    version?: string;
  }>;
  collaborate(model: string, prompt: string, documentOnly?: boolean, signal?: AbortSignal, uploads?: Upload[]): Promise<{
    result: {
      reply?: unknown;
      followUp?: unknown;
      recommendedPolicyId?: unknown;
      readyToDraft?: boolean;
      proposal?: unknown;
    } | null;
    documents: DocumentPreview[];
  }>;
  editComposer(model: string, prompt: string, rule: DesignEditRule, signal?: AbortSignal, uploads?: Upload[]): Promise<unknown>;
};
export function codexHandoffQueue(options: { cwd: string; threadId: string; remote?: string }):
  Promise<(projectId: string, requestId: string) => Promise<void>>;
