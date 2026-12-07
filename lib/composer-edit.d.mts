export interface DesignEditRule {
  frameId: string;
  component: string;
  domId?: string;
  selector?: string;
  label: string;
  property: 'margin-block-end' | 'padding-inline' | 'padding-block' | 'gap' | 'border-radius';
  baseline: string | 0;
  spacing: Record<string, number>;
}
export function designEditRule(value: unknown): DesignEditRule | undefined;
export function designEditRules(value: unknown): DesignEditRule[];
export function designPropertyLabel(property: DesignEditRule['property']): string;
export function designBaselineValue(rule: DesignEditRule): number;
export function matchesDesignArea(rule: DesignEditRule, anchor?: { stableId?: string | null; tagName?: string | null; cssPath?: string }): boolean;
export function isComposerSpacing(rule: DesignEditRule, value: unknown): value is string;
export function composerEditSchema(rule: DesignEditRule): object;
export function pixelTokens(css: string): Map<string, number | null>;
