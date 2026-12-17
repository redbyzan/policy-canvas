import type { WorkflowForm, ScreenCatalog } from './screen-authoring.mjs';
import type { PolicyStory, PolicyStoryPlan } from './policy-story.mjs';
import type { Draft, Frame, Message } from './policy.mjs';

export interface WorkflowPolicy { title: string; source: string; digest: string; story?: PolicyStory; journey?: string[] }
export const verifyRequest: string;
export const verifyResponse: string;
export { verificationCases } from './workflow-machine.mjs';
export function workflowBindings(source: string): Record<string, string[]>;
export function workflowSource(value: unknown, storyPlan?: PolicyStoryPlan): WorkflowPolicy;
export function openWorkflowSource(source: unknown): WorkflowPolicy;
export function workflowDraft(policy: WorkflowPolicy, project: { commit: string; artifact: string }, frame: Frame): Draft;
export function normalizeForm(value: unknown): WorkflowForm;
export function workflowPrompt(kind: 'story' | 'policy' | 'journey-policy' | 'screen' | 'prototype', history: Message[], context: object): string;
export function renderWorkflowForm(form: WorkflowForm, catalog: ScreenCatalog, runtime?: boolean, legacy?: boolean | 'previous-live'):
  { html: string; sha256: string; regions: { component: string; selector: string; label: string; property: string; baseline: string; spacing: Record<string, number> }[] };
export function judgeObservations(observations: unknown, at?: string):
  { passed: boolean; cases: { id: string; label: string; expected: string; observed: string; passed: boolean }[]; at: string } | undefined;
