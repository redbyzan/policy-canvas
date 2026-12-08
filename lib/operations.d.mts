export declare class OperationConfigError extends Error {}
export interface OperationEntry {
  id: string;
  policyId: string;
  title: string;
  protocol: 'mcp' | 'http';
  operation: string;
  directory: string;
  script: string;
  feature: string;
  expected: unknown;
  descriptor?: string;
}
export declare const protocols: string[];
export declare function parseOperationFeature(source: string): number;
export declare function loadOperationRegistry(file: string | undefined): Map<string, OperationEntry[]>;
export declare function projectOperations(registry: Map<string, OperationEntry[]> | undefined, projectId: string): OperationEntry[];
export declare function operationView(entry: OperationEntry): Record<string, unknown>;
export declare function canonicalJson(value: unknown): string;
export declare function operationVersion(entry: OperationEntry, digest: string): string;
export declare function leaksCredentials(...values: string[]): boolean;
export declare function operationProbeEnv(): Record<string, string>;
export declare function runOperationProbe(entry: OperationEntry): Promise<{ revision: string; observed: unknown }>;
export declare function observeMatches(observed: unknown, expected: unknown): boolean;
