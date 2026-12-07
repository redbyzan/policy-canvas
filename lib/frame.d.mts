import type { DraftManifest } from './policy.mjs';
import type { DesignEditRule } from './composer-edit.mjs';

export const isolatedStorage: string;
export function frameScript(config: DraftManifest & { token: string }): string;
export function composerEditFrame(rule: DesignEditRule, viewSpacing?: string, comparison?: boolean, preselected?: boolean): string;
export function pmReviewFrame(withoutReply: boolean): string;
