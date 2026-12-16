import { mountPmReview, mountPreviewOverview, mountPrototypePanel, mountWorkspaceSummary } from './canvas-react/canvas.js';
import { boardAction, boardTransport, ui } from './canvas-context.js';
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
import { createShell } from './canvas-workspace-view.js';
import { createDelivery } from './canvas-development.js';
import { createTests } from './canvas-implementation-panel.js';
import { createFiles } from './canvas-file-actions.js';
import { createBridge } from './canvas-review-import.js';
import { createAuthoring } from './canvas-screen-authoring.js';
import { createOutbox } from './canvas-development-outbox.js';
import { createWeb } from './canvas-web-evidence.js';
import { createBatchSelection } from './canvas-batch-selection.js';

// Connect feature commands before mounting listeners. Some flows call back into navigation or the workspace view.
const startupCommands = {};
const navigationCommands = {};
const conversationsCommands = {};
const creationCommands = {};
const policyCommands = {};
const reviewCommands = {};
const workflowCommands = {};
const composerCommands = {};
const areaCommands = {};
const attachmentsCommands = {};
const previewCommands = {};
const shellCommands = {};
const deliveryCommands = {};
const testsCommands = {};
const filesCommands = {};
const bridgeCommands = {};
const authoringCommands = {};
const outboxCommands = {};
const webCommands = {};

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
  areaCommands,
  composerCommands,
  conversationsCommands,
  shellCommands,
  testsCommands,
}));
Object.assign(conversationsCommands, createConversations({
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
  notes: ui['screen-notes'], policy: ui['overview-policy-card'], details: ui['screen-details'],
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
const batchCommands = createBatchSelection({ deliveryCommands, navigationCommands, outboxCommands, policyCommands, reviewCommands });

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
boardTransport.listen(
  startupCommands.boardMessages,
  navigationCommands.boardMessages,
  areaCommands.boardMessages,
  previewCommands.boardMessages,
  filesCommands.boardMessages,
  batchCommands.boardMessages,
);

void startupCommands.start().finally(() => batchCommands.refresh());
