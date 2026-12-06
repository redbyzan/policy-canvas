export const timestamp = '2026-12-05T04:00:00Z';
export const studio = {
  source: 'studio', account: { label: '검수 사용자' },
  active: { id: 'main', label: 'Main', ontology: 'main' },
  spaces: [{ id: 'main', label: 'Main', ontology: 'main', selectable: true },
    { id: 'dev', label: '개발 스페이스', ontology: 'dev', selectable: true }],
};
export const ok = value => ({ ok: true, value });
export const rpc = value => async () => ok(value);
export const application = { rid: 'ri.ontology.main.app.87654321-1234-4123-8123-123456789abc',
  projectRid: 'demo-project', projectName: '운영 데이터', name: '주간 운영 대시보드', version: 2 };
export const appReady = { status: 'ready', active: application };
export const project = { rid: 'demo-project', name: '운영 데이터', role: 'OWNER', locked: false };
export const vendor = { rid: 'demo-store', displayName: '운영 스토어', description: '업무 도구', productCount: 2 };
export const products = [{
  storeRid: vendor.rid, productRid: 'demo-product', title: '운영 리포트', description: '업무 데이터를 연결하고 주간 리포트를 조회합니다.',
  version: '1.4.0', tags: ['리포트'], featured: true, inputCount: 1, outputCount: 1, installCount: 2,
}, {
  storeRid: vendor.rid, productRid: 'demo-alerts', title: '작업 알림', description: '새 작업과 완료 상태를 표시합니다.',
  version: '1.0.0', tags: ['알림'], featured: false, inputCount: 1, outputCount: 1, installCount: 0,
}];
export const siteInstall = { rid: 'demo-install', productRid: products[0].productRid,
  productTitle: products[0].title, version: products[0].version, status: 'succeeded' };
export const catalog = { storeRid: vendor.rid, cards: products };
export const productDetails = {
  ...products[0], imageSha256s: [], publishedAt: timestamp, versions: [{ version: products[0].version, publishedAt: timestamp }],
  inputs: [{ localId: 'events', displayName: '업무 데이터', required: true }],
  outputs: [{ localId: 'report', displayName: '운영 리포트' }],
};
