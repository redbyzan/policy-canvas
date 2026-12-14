export interface PolicyStory { actor: string; goal: string; value: string }
export interface PolicyStoryPlan { story: PolicyStory; journey: string[] }
export function normalizeStoryPlan(value: unknown): PolicyStoryPlan;
export function normalizePolicyStory(value: unknown): PolicyStory;
export function policyStoryLines(story: PolicyStory, journey: string[]): string[];
export function readPolicyStory(description: string): { story: PolicyStory; journey: string[] } | null;
export function policyStoryQuestion(value: unknown): string;
