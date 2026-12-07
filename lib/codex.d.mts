export function createCodexConnector(): {
  detect(force?: boolean): Promise<{
    status: string;
    models: { id: string; label: string; default: boolean }[];
    version?: string;
  }>;
  collaborate(model: string, prompt: string, documentOnly?: boolean): Promise<{
    reply?: unknown;
    followUp?: unknown;
    recommendedPolicyId?: unknown;
    readyToDraft?: boolean;
    proposal?: unknown;
  } | null>;
};
