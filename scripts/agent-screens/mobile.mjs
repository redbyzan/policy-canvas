import { createRemoteSurface } from 'agent-ui/a2ui/remote-control.ts';
import { renderRemoteMobile, renderRemoteWorkspace } from 'agent-ui/a2ui/remote-mobile.ts';
import { attachRemoteMarketplace } from 'agent-ui/remote/marketplace.ts';
import { attachRemoteWorkApps } from 'agent-ui/remote/work-apps.ts';
import { application, catalog, ok, productDetails, project, siteInstall, timestamp, vendor } from './data.mjs';

const view = new URLSearchParams(location.search).get('variant');
const id = selector => document.querySelector(selector);
const draw = (component, model, host, emit = () => {}) => {
  const name = 'unad_remote_' + component;
  renderRemoteMobile(name, createRemoteSurface(name, model), id(host), emit);
  if (id(host).dataset.component !== name) throw new Error(name);
};
const remoteBar = (title, page = 'other', settings) => draw('bar', {
  title, page, caption: page === 'chat' ? '데모 Mac · 연결됨' : '', tone: 'online',
  back: page === 'chat' ? '대화 목록' : '', refresh: false, settings,
}, '#remote-bar');
const devices = [{ id: 'demo-pc', label: '데모 Mac', space: 'Main', online: true },
  { id: 'other-pc', label: '업무 PC', space: '개발 스페이스', online: false }];
const choices = [{ id: 'demo-chatbot', label: '업무 지원 챗봇' }, { id: 'report-chatbot', label: '운영 리포트 챗봇' }];
const models = [{ id: 'sample-model', label: '기본 모델' }, { id: 'mac-codex', label: 'Codex · Mac 개인 모델' }];
const modes = [{ id: 'explore', label: '탐색' }, { id: 'build', label: '구축' }, { id: 'computer', label: '컴퓨터' }];
const kinds = { chat: '업무 지원 챗봇', fde: 'AI FDE', hyunjin: '현진 운영 봇' };
const messages = [
  { id: 'question', role: 'user', text: '이번 주 운영 지표를 정리해 주세요.', files: ['주간업무.pdf'] },
  { id: 'reply', role: 'assistant', text: '이번 주 운영 현황을 정리했습니다.\n\n- 처리 완료 42건\n- 후속 확인 3건', files: [] },
];
const groups = Object.entries(kinds).map(([kind, title]) => ({
  kind, id: kind === 'chat' ? 'demo-chatbot' : kind, title, problem: '', tasks: [
    { id: kind + '-task', kind, title: kind === 'hyunjin' ? '시설 안내 확인' : '주간 운영 현황', state: kind === 'fde' ? 'waiting' : 'idle', updatedAt: timestamp },
  ],
}));
const taskModel = {
  botSettings: true, marketplace: true, workApps: true, profile: { title: '검수 사용자', meta: 'Main · 데모 Mac' }, groups,
  start: { kind: 'chat', choiceId: '' }, choices, models, fdeCreateModes: modes, hyunjinAvailable: true,
  hyunjinConnection: 'connected', loading: false, enabled: true, creating: false, busy: false,
};
const profile = {
  open: true, account: '검수 사용자', accountState: 'ready', space: 'Main', spaceSource: 'pc', pc: '데모 Mac',
  link: '연결됨', push: 'off', confirming: false, busy: false, section: 'main', canSwitch: true,
  spaces: [{ id: 'main', label: 'Main', current: true }, { id: 'dev', label: '개발 스페이스', current: false }], spaceError: '',
};
const gate = {
  login: ['login', 'UNAD로 로그인하고 이 기기에 연결한 PC를 선택하세요.'],
  pair: ['pair', '데모 Mac을 이 휴대폰에 연결할까요?'],
  switching: ['switching', '개발 스페이스의 작업 목록을 불러오고 있습니다.'],
  'switch-failed': ['switch-failed', 'PC에서 새 스페이스의 작업 목록을 확인하지 못했습니다.'],
  disconnected: ['error', 'PC에 연결하지 못했습니다. 연결 상태를 다시 확인하세요.'],
};
if (view === 'workspace' || view === 'workspace-error') {
  remoteBar('PC 작업 공간');
  const picture = window.inventoryWorkspacePicture;
  renderRemoteWorkspace(createRemoteSurface('unad_remote_workspace', { open: true }), async (action, payload) => {
    if (view === 'workspace-error') return {};
    if (action !== 'workspace-frame' || payload.after) return null;
    return { id: 'demo-screen', width: 1280, height: 800, layers: [{ x: 0, y: 0, width: 1280, height: 800, image: picture }] };
  }, id('#remote-view'));
} else if (Object.hasOwn(gate, view)) {
  const [kind, message] = gate[view];
  remoteBar('U NAD Agent');
  draw('gate', { kind, message, code: '', busy: kind === 'switching' }, '#remote-view');
} else if (['devices', 'devices-empty', 'devices-revoke'].includes(view)) {
  remoteBar('내 PC');
  draw('devices', {
    devices: view === 'devices-empty' ? [] : devices, activeId: '', confirmingId: view === 'devices-revoke' ? 'demo-pc' : '',
    busy: false, push: view === 'devices' ? { state: 'off', message: '' } : null,
  }, '#remote-view');
} else if (['tasks', 'profile', 'profile-settings', 'create-fde', 'create-chat', 'create-hyunjin'].includes(view)) {
  const creating = view.startsWith('create-');
  remoteBar(creating ? '새 작업' : '대화', creating ? 'other' : 'menu');
  draw('tasks', { ...taskModel, creating, start: { kind: creating ? view.slice(7) : 'chat', choiceId: '' } }, '#remote-view');
  if (view.startsWith('profile')) draw('profile', {
    ...profile, section: view === 'profile-settings' ? 'settings' : 'main',
  }, '#remote-profile');
} else if (['bot-chat', 'bot-hyunjin'].includes(view)) {
  const regular = view === 'bot-chat';
  remoteBar(regular ? '챗봇 연결' : '현진 운영 봇 설정');
  draw('bot_settings', { kind: regular ? 'chat' : 'hyunjin', choices, selected: ['demo-chatbot'],
    enabled: true, connected: false, busy: false, loading: false, error: '' }, '#remote-view');
} else if (view === 'marketplace' || view === 'marketplace-detail') {
  remoteBar('대화', 'menu');
  draw('tasks', taskModel, '#remote-view');
  const replies = { stores: [vendor], catalog, detail: productDetails, image: null, projects: [project],
    installations: [siteInstall], 'install.list': [], 'work.list': [] };
  attachRemoteMarketplace(id('#remote-marketplace'), async operation => ok(replies[operation]), {
    install: true, work: true, managed: false, openWork: async () => false, signIn() {}, close() {},
  });
} else if (view === 'work-apps' || view === 'work-apps-empty') {
  remoteBar('내 앱');
  attachRemoteWorkApps(id('#remote-view'), {
    list: async () => ok(view === 'work-apps' ? [application] : []),
    authorize: async () => ok('https://example.invalid/'), close() {},
  });
} else {
  const kind = view === 'thread-chat' || view === 'thread-attachment' ? 'chat' : view === 'thread-hyunjin' ? 'hyunjin' : 'fde';
  const pendingKind = view === 'thread-approval' ? 'approval' : view === 'thread-question' ? 'question' : view === 'thread-plan' ? 'plan' : '';
  const running = ['thread-running', 'thread-redirect'].includes(view);
  const fdeControls = kind === 'fde' ? { open: view === 'thread-settings', model: 'mac-codex', mode: 'explore', models, modes, busy: false, disabled: false } : undefined;
  remoteBar(kinds[kind], 'chat', fdeControls && { open: fdeControls.open });
  draw('thread', {
    owner: 'capture/' + kind, messages, kind, studioOrigin: '', fdeControls,
    live: running ? { status: '작업 중', text: '이번 주 리포트를 확인하고 있습니다.', log: [{ kind: 'note', text: '데이터를 읽었습니다.' }] } : null,
    pending: pendingKind ? { kind: pendingKind, id: 'review', prompt: '주간 집계 기준을 확인해 주세요.', options: choices, remoteAllowed: true } : null,
    draft: view === 'thread-redirect' ? '처리 완료 항목만 다시 확인해 주세요.' : '', outgoing: null,
    canSend: !running, running, stopping: false, canStop: running, loading: false, deciding: false,
    canRedirect: running, redirecting: false, limit: 0, attachError: '',
    attachments: view === 'thread-attachment' ? [{ id: 'example-file', name: '주간업무.pdf', bytes: 1870 }] : [],
  }, '#remote-view');
}
document.documentElement.dataset.inventoryReady = 'true';
