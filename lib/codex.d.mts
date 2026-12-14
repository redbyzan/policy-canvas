import type { DocumentPreview, Upload } from './attachments.mjs';
import type { DesignEditRule } from './composer-edit.mjs';
import type { ScreenCatalog } from './screen-authoring.mjs';
import type { CanvasFileReference } from './canvas-files.mjs';

export function createCodexConnector(): {
  detect(force?: boolean): Promise<{
    status: string;
    models: { id: string; label: string; default: boolean }[];
    version?: string;
  }>;
  collaborate(model: string, prompt: string, documentOnly?: boolean, signal?: AbortSignal, uploads?: Upload[], catalog?: ScreenCatalog, reference?: CanvasFileReference): Promise<{
    result: {
      reply?: unknown;
      followUp?: unknown;
      recommendedPolicyId?: unknown;
      readyToDraft?: boolean;
      proposal?: unknown;
      screen?: unknown;
    } | null;
    documents: DocumentPreview[];
  }>;
  workflow(model: string, prompt: string, kind: 'policy' | 'screen' | 'prototype', signal?: AbortSignal, reference?: CanvasFileReference): Promise<unknown>;
  editComposer(model: string, prompt: string, rule: DesignEditRule, signal?: AbortSignal, uploads?: Upload[]): Promise<unknown>;
};
export function codexHandoffQueue(options: { cwd: string; threadId: string; remote?: string }):
  Promise<(projectId: string, requestId: string) => Promise<void>>;
