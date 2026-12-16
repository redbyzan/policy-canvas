import type { DevelopmentBrief } from '../workspace.js';

/** Plain-text rendering of the brief shown in the inbox and the approval dialog. */
export declare function developmentBriefText(brief: Pick<DevelopmentBrief, 'batch' | 'change' | 'gherkin'>): string;
/** The prompt a developer pastes into a coding agent for one inbox request. */
export declare function developmentRequestMessage(options: {
  projectId: string; requestId: string; notice?: boolean; origin?: string; approvalUrl?: string;
}): string;
