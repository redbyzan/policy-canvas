import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const desktop = {
  'signed-out': ['unad.connection'],
  profile: ['unad.studio-space', 'chat.account'],
  chat: ['chat.history', 'chat.ui.window'],
  'chat-search': ['chat.history'],
  'chat-connect': ['unad.connection'],
  'file-queue': ['chat.composer'],
  'file-viewer': ['documents.preview'],
  'fde-list': ['fde.conversation.navigation'],
  'fde-chat': ['fde.conversation', 'fde.conversation.navigation'],
  'fde-approval': ['fde.approval'],
  hyunjin: ['hyunjin.connection'],
  'hyunjin-export': ['hyunjin.export'],
  'hyunjin-chat': ['hyunjin.connection', 'hyunjin.conversation'],
  browser: ['workspace.browser'],
  'browser-task': ['workspace.browser', 'fde.browser'],
  'browser-options': ['workspace.browser'],
  'update-ready': ['desktop.release'],
  'update-failed': ['desktop.release'],
  marketplace: ['marketplace.discovery'],
  'marketplace-detail': ['marketplace.discovery'],
  'marketplace-install': ['marketplace.installation', 'marketplace.recovery'],
  'marketplace-install-prep': ['marketplace.installation'],
  'marketplace-install-draft': ['marketplace.installation'],
  'marketplace-work': ['marketplace.work'],
  'work-apps': ['work-apps.published'],
  'empty-apps': ['work-apps.published'],
  'work-app': ['work-apps.published'],
  'marketing-investigation': ['marketing.investigation'],
  'funeral-location': ['funeral.facility'],
  'pc-fill': ['approved-pc.fill'],
};
const mobile = {
  marketplace: ['marketplace.discovery'],
  'marketplace-detail': ['marketplace.discovery'],
};

export async function readRegisteredPolicies(policyRoot, commit, frames) {
  const folder = join(policyRoot, 'policies');
  const registry = JSON.parse(await readFile(join(folder, 'registry.json'), 'utf8'));
  const linked = new Set();
  for (const frame of frames) {
    const variant = frame.id.replace(/^agent-(?:pc|phone)-/, '');
    const ids = (frame.renderer === 'pc' ? desktop : mobile)[variant] ?? [];
    for (const id of ids) linked.add(id);
    frame.policyIds = [...frame.policyIds, ...ids.map(id => 'registry:' + id)];
  }
  const byId = new Map(registry.policies.filter(entry => entry.status === 'active').map(entry => [entry.id, entry]));
  const documents = await Promise.all([...linked].map(async id => {
    const record = byId.get(id);
    if (!record || !/^[a-z0-9-]+(?:\/[a-z0-9-]+)+\.feature\.md$/.test(record.file)) {
      throw new Error('등록 정책 원문을 확인해 주세요. ' + id);
    }
    const markdown = await readFile(join(folder, record.file), 'utf8');
    const title = /^# 기능: (.+)$/m.exec(markdown)?.[1];
    if (!title) throw new Error('등록 정책의 Gherkin 기능 제목을 확인해 주세요. ' + id);
    return { id: 'registry:' + id, title, markdown, scenarios: [], status: '등록 정책',
      source: 'unad-agent/policies/' + record.file };
  }));
  return { commit, documents, unlinked: [...byId.keys()].filter(id => !linked.has(id)) };
}
