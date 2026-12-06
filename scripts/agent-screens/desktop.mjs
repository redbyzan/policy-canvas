import { createPrototypeBrowser } from 'agent-ui/workspace/browser-adapter.ts';
import { showProductPanel } from './desktop-surfaces.mjs';
import { createPolicyDemoFixture } from 'policy-fixture';
import { appReady, application, catalog, productDetails, project, rpc, siteInstall, studio, vendor } from './data.mjs';

const variant = new URLSearchParams(location.search).get('variant');
const fixture = createPolicyDemoFixture(() => {});
const bridge = fixture.bridge;
bridge.localPrototype = variant === 'file-viewer';
const target = bridge.target;
bridge.target = async () => {
  const result = await target();
  return { ...result, value: { ...result.value, publishedWorkApps: true } };
};
bridge.studioProfile = {
  status: rpc(variant === 'signed-out' ? { source: 'unavailable', account: null, active: null, spaces: [] } : studio),
  switchSpace: rpc(studio), signOut: rpc(undefined),
};
if (variant === 'signed-out') {
  bridge.catalog = async () => ({ ok: false, code: 'SIGN_IN_REQUIRED', message: 'UNAD 로그인 필요' });
  bridge.list = bridge.catalog;
}
const noop = () => () => {};
bridge.updates = {
  state: rpc(variant === 'update-ready' ? { state: 'ready', canRestart: true } :
    variant === 'update-failed' ? { state: 'failed', reason: 'offline' } : { state: 'idle' }),
  check: rpc(undefined), cancel: rpc({state: 'idle'}), onState: noop, onPrepare: noop,
  restoreDraft: rpc(null), consumeDraft: rpc(undefined),
};
bridge.publishedWorkApps = {
  list: rpc(variant === 'empty-apps' ? [] : [application]), open: rpc(appReady), layout: rpc(undefined),
  close: rpc({ active: null, status: 'closed' }), signIn: rpc(true), onState: noop,
};
const draft = { rid: 'demo-draft', ...{ productRid: siteInstall.productRid, projectRid: project.rid, version: siteInstall.version },
  lock: false, revision: 1, status: 'open', supportsSubmissionCorrelation: true,
  inputs: [{ localId: 'events', displayName: '업무 데이터', required: true, filled: false, problems: [] }],
  blockers: [], ready: false };
if (variant === 'browser-mcp') {
  bridge.issueExternalBrowserGrant = rpc(null);
  bridge.revokeExternalBrowserGrant = rpc(null);
}
if (variant === 'hyunjin-export') {
  const read = bridge.hyunjinChat.read;
  bridge.hyunjinChat.read = async id => {
    const result = await read(id);
    if (!result.ok) return result;
    const last = result.value.turns.at(-1);
    last.prompt = '주간 집계 표와 지역별 집계를 Excel로 정리해 주세요.';
    last.answer = '### 주간 집계\n\n| 항목 | 건수 |\n| --- | ---: |\n| 완료 | 42 |\n\n### 지역별 집계\n\n| 지역 | 건수 |\n| --- | ---: |\n| 서울 | 18 |';
    return result;
  };
}
const pendingKind = { 'fde-question': 'question', 'fde-plan': 'plan', 'fde-approval': 'approval' }[variant];
if (pendingKind) {
  const fdeRead = bridge.fde.fdeRead;
  bridge.fde.fdeRead = async id => {
    const result = await fdeRead(id);
    if (!result.ok) return result;
    const question = '주간 집계 기준을 확인해 주세요.';
    return { ...result, value: { ...result.value, session: { ...result.value.session, hasPending: true },
      pending: { kind: pendingKind, callId: 'review-demo', tool: 'sample_review',
        data: { question, plan: question, summary: question, text: question }, input: question } } };
  };
}
bridge.marketplace = {
  stores: rpc([vendor]), catalog: rpc(catalog), detail: rpc(productDetails), image: rpc(null),
  projects: rpc([project]), installations: rpc([siteInstall]),
  install: { list: rpc(variant === 'marketplace-install-draft' ? [draft] : []), read: rpc({ ...draft, checking: false }),
    create: rpc(draft), candidates: rpc([{ rid: 'demo-input', displayName: '주간 업무 기록', projectDisplayName: project.name, selectable: true }]) },
  work: { list: rpc([]), status: rpc(null) },
};
const connectedPhone = ['phone-online', 'phone-revoke'].includes(variant);
const phoneStatus = { available: true, state: connectedPhone ? 'online' : 'off', connected: connectedPhone };
window.unadRemote = {
  status: async () => phoneStatus, onStatus: noop, start: async () => phoneStatus,
  stop: async () => phoneStatus, pair: async () => phoneStatus, revoke: async () => phoneStatus,
};
window.unadChat = bridge;
window.unadBrowser = createPrototypeBrowser();
try {
  localStorage.setItem('unad-chat-experiment.session', fixture.defaultSession);
  localStorage.setItem('unad-linked-chatbots:https://chat-policy-prototype.invalid:policy-prototype',
    JSON.stringify(['prototype-chatbot', 'prototype-preview']));
} catch {}
window.showInventoryProductPanel = showProductPanel;
