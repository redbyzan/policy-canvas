import { mountPmReview, mountPreviewOverview, mountPrototypePanel, mountWorkspaceSummary } from './canvas-react/canvas.js';
import { boardAction, boardTransport, ui } from './canvas-context.js';
import type { BoardMessagePayloads } from './canvas-board-transport.js';
import { createStartup } from './canvas-startup.js';
import { createNavigation } from './canvas-navigation.js';
import { createConversations } from './canvas-conversation-flow.js';
import { createCreation } from './canvas-creation.js';
import { createPolicy } from './canvas-policy-panel.js';
import { createReview } from './canvas-policy-review.js';
import { createWorkflow } from './canvas-policy-workflow.js';
import { createComposer } from './canvas-composer.js';
import { createArea } from './canvas-screen-editing.js';
import { createAttachments } from './canvas-attachments.js';
import { createPreview } from './canvas-preview.js';
import { createShell, createWorkspaceShell } from './canvas-workspace-view.js';
import { createDelivery } from './canvas-development.js';
import { createTests } from './canvas-implementation-panel.js';
import { createFiles } from './canvas-file-actions.js';
import { createBridge } from './canvas-review-import.js';
import { createAuthoring } from './canvas-screen-authoring.js';
import { createOutbox } from './canvas-development-outbox.js';
import { createWeb } from './canvas-web-evidence.js';
import { createBatchSelection } from './canvas-batch-selection.js';

// Connect feature commands before mounting listeners. Some flows call back into navigation or the workspace view.
const startupCommands = {} as ReturnType<typeof createStartup>;
const navigationCommands = {} as ReturnType<typeof createNavigation>;
const conversationsCommands = {} as ReturnType<typeof createConversations>;
const creationCommands = {} as ReturnType<typeof createCreation>;
const policyCommands = {} as ReturnType<typeof createPolicy>;
const reviewCommands = {} as ReturnType<typeof createReview>;
const workflowCommands = {} as ReturnType<typeof createWorkflow>;
const composerCommands = {} as ReturnType<typeof createComposer>;
const areaCommands = {} as ReturnType<typeof createArea>;
const attachmentsCommands = {} as ReturnType<typeof createAttachments>;
const previewCommands = {} as ReturnType<typeof createPreview>;
const shellCommands = {} as ReturnType<typeof createShell>;
const deliveryCommands = {} as ReturnType<typeof createDelivery>;
const testsCommands = {} as ReturnType<typeof createTests>;
const filesCommands = {} as ReturnType<typeof createFiles>;
const bridgeCommands = {} as ReturnType<typeof createBridge>;
const authoringCommands = {} as ReturnType<typeof createAuthoring>;
const outboxCommands = {} as ReturnType<typeof createOutbox>;
const webCommands = {} as ReturnType<typeof createWeb>;

const shellView = createWorkspaceShell();

Object.assign(startupCommands, createStartup({
  composerCommands,
  conversationsCommands,
  creationCommands,
  deliveryCommands,
  navigationCommands,
  policyCommands,
  reviewCommands,
  shellCommands,
}));
Object.assign(navigationCommands, createNavigation({
  shellView,
  areaCommands,
  composerCommands,
  conversationsCommands,
  shellCommands,
  testsCommands,
}));
Object.assign(conversationsCommands, createConversations({
  shellView,
  areaCommands,
  attachmentsCommands,
  composerCommands,
  navigationCommands,
  policyCommands,
  shellCommands,
  startupCommands,
  webCommands,
  workflowCommands,
}));
Object.assign(creationCommands, createCreation({
  conversationsCommands,
  navigationCommands,
  outboxCommands,
  policyCommands,
  reviewCommands,
  shellCommands,
}));
Object.assign(policyCommands, createPolicy({
  shellView,
  areaCommands,
  composerCommands,
  conversationsCommands,
  creationCommands,
  navigationCommands,
  previewCommands,
  reviewCommands,
  shellCommands,
  workflowCommands,
}));
Object.assign(reviewCommands, createReview({
  composerCommands,
  conversationsCommands,
  navigationCommands,
  policyCommands,
  previewCommands,
  shellCommands,
}));
Object.assign(workflowCommands, createWorkflow({
  composerCommands,
  conversationsCommands,
  policyCommands,
  reviewCommands,
  shellCommands,
}));
Object.assign(composerCommands, createComposer({
  areaCommands,
  attachmentsCommands,
  authoringCommands,
  conversationsCommands,
  navigationCommands,
  policyCommands,
  reviewCommands,
  shellCommands,
  workflowCommands,
}));
Object.assign(areaCommands, createArea({
  composerCommands,
  conversationsCommands,
  creationCommands,
  navigationCommands,
  shellCommands,
}));
Object.assign(attachmentsCommands, createAttachments({ composerCommands, conversationsCommands }));
Object.assign(previewCommands, createPreview({
  views: { mountPmReview, mountPreviewOverview, mountPrototypePanel },
  areaCommands,
  deliveryCommands,
  navigationCommands,
  policyCommands,
  reviewCommands,
  shellCommands,
  workflowCommands,
}));
const summary = mountWorkspaceSummary({
  notes: ui['screen-notes']!, policy: ui['overview-policy-card']!, details: ui['screen-details']!,
}, {
  openPolicy: () => policyCommands.openPolicyAction(),
  showScreen: id => boardAction('workspace:show-screen', { id }),
});
Object.assign(shellCommands, createShell({
  composerCommands,
  conversationsCommands,
  creationCommands,
  navigationCommands,
  policyCommands,
  previewCommands,
  reviewCommands,
  summary,
  view: shellView,
  testsCommands,
  workflowCommands,
}));
Object.assign(deliveryCommands, createDelivery({ policyCommands, reviewCommands, shellCommands, workflowCommands }));
Object.assign(testsCommands, createTests({ policyCommands }));
Object.assign(filesCommands, createFiles({ conversationsCommands, shellCommands }));
Object.assign(bridgeCommands, createBridge({ areaCommands, shellCommands }));
Object.assign(authoringCommands, createAuthoring({
  conversationsCommands,
  creationCommands,
  reviewCommands,
  startupCommands,
  workflowCommands,
}));
Object.assign(outboxCommands, createOutbox({ creationCommands, deliveryCommands }));
Object.assign(webCommands, createWeb({ conversationsCommands }));
const batchCommands = createBatchSelection({ composerCommands, deliveryCommands, navigationCommands, outboxCommands, policyCommands, reviewCommands });

startupCommands.mount();
navigationCommands.mount();
conversationsCommands.mount();
creationCommands.mount();
policyCommands.mount();
reviewCommands.mount();
workflowCommands.mount();
composerCommands.mount();
areaCommands.mount();
attachmentsCommands.mount();
deliveryCommands.mount();
testsCommands.mount();
filesCommands.mount();
bridgeCommands.mount();
authoringCommands.mount();
outboxCommands.mount();
batchCommands.mount();

// The page registers handlers once, including when restored from the back-forward cache.
type BoardPayloads = BoardMessagePayloads<
  typeof startupCommands.boardMessages & typeof navigationCommands.boardMessages & typeof areaCommands.boardMessages &
  typeof previewCommands.boardMessages & typeof filesCommands.boardMessages & typeof batchCommands.boardMessages
>;
boardTransport.listen<BoardPayloads>(
  startupCommands.boardMessages,
  navigationCommands.boardMessages,
  areaCommands.boardMessages,
  previewCommands.boardMessages,
  filesCommands.boardMessages,
  batchCommands.boardMessages,
);

void startupCommands.start().finally(() => batchCommands.refresh());
