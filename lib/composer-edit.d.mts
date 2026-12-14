export interface DesignEditRule {
  frameId: string;
  component: string;
  domId?: string;
  selector?: string;
  label: string;
  property: 'margin-block-end' | 'padding-inline' | 'padding-block' | 'padding-block-start' | 'gap' | 'border-radius' | 'html-area';
  baseline: string | 0;
  baselinePx?: number;
  automatic?: true;
  spacing: Record<string, number>;
}
export interface HtmlAreaChange {
  styles: Record<string, string>;
  text?: string;
  childOrder?: number[];
}
export interface InlineAreaEdit {
  kind: 'inline-edit';
  trigger: string;
  value: string;
  label: string;
  saveOnBlur: boolean;
}
export interface HtmlAreaPatch extends HtmlAreaChange {
  nearby?: Record<string, HtmlAreaChange>;
  interaction?: InlineAreaEdit;
}
export type ScreenEditValue = string | HtmlAreaPatch;
export function designEditRule(value: unknown): DesignEditRule | undefined;
export function designEditRules(value: unknown): DesignEditRule[];
export function designPropertyLabel(property: DesignEditRule['property']): string;
export function designBaselineValue(rule: DesignEditRule): number;
export function autoSectionRule(frameId: string, component: string, label: string, selector: unknown, property: unknown,
  baselinePx: unknown, spacing: Record<string, number>): DesignEditRule | undefined;
export function isHtmlAreaSelector(selector: unknown): selector is string;
export function htmlAreaRule(frameId: string, component: string, label: string, selector: unknown,
  spacing: Record<string, number>): DesignEditRule | undefined;
export function matchesDesignArea(rule: DesignEditRule, anchor?: { stableId?: string | null; tagName?: string | null; cssPath?: string }): boolean;
export function isComposerSpacing(rule: DesignEditRule, value: unknown): value is string;
export function isAreaChildOrder(value: unknown): value is number[];
export function isNearbyAreaKey(value: unknown): value is string;
export function isInlineAreaEdit(value: unknown): value is InlineAreaEdit;
export function isHtmlAreaPatch(value: unknown): value is HtmlAreaPatch;
export function isScreenEditValue(rule: DesignEditRule, value: unknown): value is ScreenEditValue;
export function htmlAreaProposalPatch(proposal: { styles: unknown; text: unknown; childOrder?: unknown }, current: HtmlAreaPatch | undefined,
  editableText: boolean): HtmlAreaPatch | undefined;
export function composerEditSchema(rule: DesignEditRule): object;
export function cssDesignTokens(css: string): Map<string, string | null>;
export function usesDeclaredCssTokens(styles: Record<string, string>, tokens: Map<string, string | null>): boolean;
export function pixelTokens(css: string): Map<string, number | null>;
export function areaTranslateParts(value?: string): string[];
