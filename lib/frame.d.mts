import type { DraftManifest } from './policy.mjs';
import type { DesignEditRule, HtmlAreaPatch } from './composer-edit.mjs';

export const isolatedStorage: string;
export const canvasZoomBridge: string;
export function htmlSectionPicker(rules: DesignEditRule[], inspect?: boolean, activeSelector?: string,
  liveEdits?: { selector: string; component: string; patch: HtmlAreaPatch }[]): string;
export function htmlAreaEditFrame(rule: DesignEditRule, patch?: HtmlAreaPatch, interactive?: boolean, highlight?: boolean): string;
export function frameScript(config: DraftManifest & { token: string }): string;
export function composerEditFrame(rule: DesignEditRule, viewSpacing?: string, comparison?: boolean, preselected?: boolean,
  options?: { passive?: boolean }): string;
export function pmReviewFrame(withoutReply: boolean): string;
