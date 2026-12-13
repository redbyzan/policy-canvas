export interface CucumberEvidence {
  status: 'passed' | 'failed';
  cases: number;
  runScope: string;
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
  cucumber: { runnable: boolean; blocked: boolean; completedAt?: string; legacy?: boolean; result: CucumberEvidence | null } | null;
}
export function policyImplementation(root: string | undefined, project: string, source: string | undefined,
  enabled?: boolean, screenId?: string): Promise<ImplementationEvidence[]>;
export function policyImplementationResponse(root: string | undefined, project: string, source: string | undefined,
  enabled?: boolean, screenId?: string, previousSources?: unknown[]): Promise<{ evidence: ImplementationEvidence[]; scenarios: string[];
    needsReconnection?: boolean }>;
export function runPolicyCucumber(root: string | undefined, project: string, source: string, scenario: unknown,
  screenId?: string): Promise<CucumberEvidence>;
export function completePolicyImplementation(root: string, project: string, policyFile: string, screenId: string): number;
export function verifyPolicyImplementation(root: string, project: string): boolean;
export interface VerificationTarget {
  policyFile: string;
  scenario: string;
  checks?: { path: string; test: string }[];
  npmScript?: string;
}
export function verificationTargets(root: string | undefined, project: string, source: string | undefined): VerificationTarget[];

export const policySource: (source: string) => string;
export interface RegisteredContext {
  scenario: string;
  policyFile: string;
  status: 'unverified' | 'registered' | 'passed' | 'failed';
  checks: { path: string; test: string; sha256: string; text: string }[];
  implementation: { path: string; line: number; excerpt: string; sha256: string; description: string }[];
}
export function registeredContext(root: string | undefined, project: string, source: string): RegisteredContext[];
