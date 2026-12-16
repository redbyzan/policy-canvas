import type { ConversationViews, ConversationViewSlots, AttachmentViewHost, AttachmentViews, ProductTestOverviewState, ProductTestReport, ProductTestViewHost, ProductTestViews } from '@policy-canvas/contracts/canvas';

export function mountAttachmentViews(options: AttachmentViewHost): AttachmentViews;

export function mountConversationViews(slots: ConversationViewSlots): ConversationViews;

export const areaMessageLimit: number;

export function mountProductTests(options: ProductTestViewHost): ProductTestViews;
export function mountProductTestOverview(slot: HTMLElement, onOpen: () => void): (state: ProductTestOverviewState) => void;
export function productTestSummary(reports: readonly ProductTestReport[]): string;
export const productTestLabels: Record<'passed' | 'failed' | 'unverified' | 'unavailable' | 'error', string>;
export const noProductTest: string;

export { mountCanvasNavigation } from '../../../../../lib/canvas-navigation.mjs';

export { mountConversationComposer, mountConversationModelPicker } from '../../../../../lib/canvas-composer.mjs';

export { mountPolicyApproval, mountPolicyReader } from '../../../../../lib/canvas-policy-review.mjs';

export { isWorkbenchApproved, mountBatchSelection, mountBatchWorkView, workbenchPolicyStatus } from '../../../../../lib/canvas-batch.mjs';

export { mountPolicyDraftEditor, mountWorkflowPolicyEditor } from '../../../../../lib/canvas-policy-authoring.mjs';

export { mountWorkflowDialog, mountWorkflowHistory, mountWorkflowMachine } from '../../../../../lib/canvas-workflow.mjs';

export {
  mountPolicyFields, mountScreenRegistration, renderChangeScope as renderReactChangeScope,
} from '../../../../../lib/canvas-screen-creation.mjs';

export {
  mountDevelopmentApprovalView, mountDevelopmentInboxView, mountDevelopmentOutboxView, mountDevelopmentRequestView,
  mountGitHubHandoffView, mountHandoffReviewView,
} from '../../../../../lib/canvas-development.mjs';

export {
  manualAreaView, mountAreaSelection, mountAreaToolbar, mountManualAreaFields, mountScreenAreaStatus,
} from '../../../../../lib/canvas-screen-area.mjs';
