export interface CucumberEvidence {
  status: 'passed' | 'failed';
  cases: number;
  outcomes: Record<string, number>;
  checkedAt: string;
}
export interface ProductTestEvidence {
  kind: 'node' | 'cucumber';
  version?: string;
  status: 'unverified' | 'passed' | 'failed' | 'unavailable';
  checkedAt?: string;
  unavailableReason?: string;
  runnable: boolean;
  lastAttempt?: { at: string; message: string; version?: string };
  previous: { version: string; policyDigest: string; status: 'passed' | 'failed'; checkedAt: string }[];
}
export interface ImplementationEvidence {
  scenario: string;
  policyFile: string;
  implementation: { path: string; line: number; excerpt: string; sha256: string; description: string;
    change?: { kind: 'added' | 'modified'; diff: string; truncated: boolean } }[];
  checks: { path: string; test: string; sha256: string }[];
  status: 'unavailable' | 'unverified' | 'passed' | 'failed';
  checkedAt?: string;
  revision?: string | null;
  productTests: ProductTestEvidence[];
  historical?: true;
  cucumber: { runnable: boolean; blocked: boolean; completedAt?: string; result: CucumberEvidence | null } | null;
}
export function policyImplementation(root: string | undefined, project: string, source: string | undefined,
  enabled?: boolean, needsCompletion?: boolean): ImplementationEvidence[];
export function policyImplementationResponse(root: string | undefined, project: string, source: string | undefined,
  enabled?: boolean, needsCompletion?: boolean, previousSources?: unknown[]): { evidence: ImplementationEvidence[]; scenarios: string[];
    needsReconnection?: boolean };
export function runPolicyCucumber(root: string | undefined, project: string, source: string, scenario: unknown,
  needsCompletion?: boolean): Promise<CucumberEvidence>;
export function completePolicyImplementation(root: string, project: string, policyFile: string): number;
export function verifyPolicyImplementation(root: string, project: string): boolean;
