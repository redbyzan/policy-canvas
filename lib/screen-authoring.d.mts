import type { DesignEditRule } from './composer-edit.mjs';

export interface ScreenDesign {
  id: string;
  label: string;
  version: string;
}
interface ScreenDescription {
  title: string;
  summary: string;
  policy: { title: string; scenario: string; given: string; when: string; then: string } | null;
}
interface CatalogScreen extends ScreenDescription {
  layout: 'stack' | 'columns';
  sections: { componentId: string; title: string; text: string | null; items: { label: string; value: string }[]; spacing: string }[];
  form?: WorkflowForm;
  surface?: never;
}
interface A2uiScreen extends ScreenDescription {
  form?: never;
  surface: unknown;
}
export type ScreenSpec = CatalogScreen | A2uiScreen;
export interface WorkflowForm {
  title: string; summary: string; label: string; placeholder: string; submit: string; error: string; success: string;
}
export interface ScreenCatalog {
  authoringProtocol?: 'a2ui-1.0';
  palette: Record<string, string>;
  colors: Record<string, string>;
  design: ScreenDesign;
  layouts: CatalogScreen['layout'][];
  digest: string;
  spacing: Record<string, number>;
  components: { id: string; label: string; kind: 'text' | 'properties' | 'status' | 'disclosure' }[];
}
export function openScreenCatalog(source: string, designCss: string, design: ScreenDesign): ScreenCatalog;
export function normalizeScreenSpec(value: unknown, catalog: ScreenCatalog): ScreenSpec;
export function manualScreenSpec(value: unknown, catalog: ScreenCatalog): ScreenSpec;
export function screenAuthoringContext(catalog: ScreenCatalog): object;
export const screenAuthoringInstructions: string;
export function screenInstructionsFor(catalog: ScreenCatalog): string;
export function renderAuthoredScreen(spec: ScreenSpec, catalog: ScreenCatalog):
  { html: string; sha256: string; regions: Omit<DesignEditRule, 'frameId'>[] };
