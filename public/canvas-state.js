export const defaultMessageGuide = '이 화면에서 정할 동작을 설명해 주세요.';

export const workspaceState = {
  policies: new Map(),
  state: { revision: 0, screens: {} },
  project: undefined,
  activeProjectId: undefined,
  proposals: [],
  reviewPrototypes: [],
  requestKey: undefined,
  frameEditor: undefined,
  frameEditors: [],
  areaInspectionFrame: undefined,
  screenAuthoring: undefined,
  projectDesign: undefined,
  projectPolicyContext: undefined,
  pmReview: undefined,
  handoffFrameId: undefined,
  conversationResumeFrames: {},
};

export const navigationState = {
  lastScreenKey: undefined,
  lastConversationKey: undefined,
  frames: new Map(),
  selected: undefined,
  target: undefined,
  tab: 'screen',
  libraryLoaded: false,
};

export const conversationState = {
  messageDrafts: new Map(),
  messageGuide: defaultMessageGuide,
  dialogueFeedback: new Map(),
  unreadResponses: new Set(),
  dialogueArea: undefined,
  activeConversationId: undefined,
  ready: false,
  dialoguePending: undefined,
  policyStartFailures: new Map(),
};

export const editState = {
  screenEditing: undefined,
  pausedScreenEdits: new Map(),
  selectedArea: undefined,
  areaPoint: undefined,
  areaComposerOpen: false,
  areaPicking: false,
  openingAreaRequest: undefined,
};

export const policyState = {
  referenceFrames: new Map(),
  revisionBases: new Map(),
  policyRequest: undefined,
  policyId: undefined,
  candidateId: undefined,
  reviewMode: 'changes',
  reviewFrame: undefined,
  inspection: undefined,
  inspectionFailure: undefined,
  editingFrame: undefined,
  newPolicyFrame: undefined,
  savedDraft: undefined,
};

export const previewState = {
  currentRun: undefined,
  activeExample: undefined,
  activeDesign: undefined,
  designPreviewRevision: undefined,
  pmSession: undefined,
  reportedPass: undefined,
};

export const activity = {
  busy: false,
};

export const bridgeState = {
  pendingBridgeReview: undefined,
  bridgeImportSequence: 0,
};
