import { createFuneralSurface } from 'agent-ui/a2ui/catalog.ts';
import { resolveFacilityLocations } from 'agent-ui/a2ui/location.ts';
import { renderFuneralSurface } from 'agent-ui/a2ui/renderer.ts';
import { renderMarketingInvestigation } from 'agent-ui/a2ui/marketing-investigation.ts';
import { createPcFillSurface, renderPcFillSurface } from 'agent-ui/a2ui/approved-pc-fill.ts';
import { timestamp } from './data.mjs';

export async function showProductPanel(variant) {
  const transcript = document.querySelector('#history-messages');
  if (variant === 'marketing-investigation') {
    const saved = { time: timestamp, observation: timestamp, period: { start: '2026-12-01', end: '2026-12-05' },
      cohort: '전체 방문', filters: [{ label: '채널', value: '전체' }] };
    const report = { title: '방문 지표 조사', question: '지난주 대비 방문 건수를 비교해 주세요.', saved,
      current: { ...saved, time: '2026-12-06T04:00:00Z' },
      rows: [{ label: '방문', unit: '건', saved: 120, current: 135, delta: 15 }], status: 'compared', note: null };
    const panel = renderMarketingInvestigation('inventory-marketing', report, { available: true, pending: false, error: null }, () => {});
    if (!panel) throw new Error('마케팅 근거 패널을 표시하지 못했습니다.');
    transcript.replaceChildren(panel);
  } else if (variant === 'funeral-location') {
    const facility = { rid: 'demo-facility', title: '가상 장례식장', officialAddress: '가상로 100', officialSource: 'https://source.example/facility' };
    const report = await resolveFacilityLocations([facility], { id: 'capture', async resolve() {
      return [
        { key: 'main', label: '가상 장례식장', address: '가상로 100', latitude: 37.1, longitude: 127.1 },
        { key: 'alternate', label: '가상 장례식장 별관', address: '가상로 102', latitude: 37.2, longitude: 127.2 },
      ];
    } }, 'demo-facility-request');
    if (!renderFuneralSurface(createFuneralSurface('inventory-facility', report, '시설 위치와 주소 후보', false), transcript,
      { officialSourceOrigin: 'https://source.example' })) throw new Error('시설 목록을 표시하지 못했습니다.');
  } else if (variant === 'pc-fill') {
    const target = { siteLabel: '합성 업무 사이트', route: '/demo/input', deviceLabel: '데모 PC' };
    const fields = [{ key: 'item', label: '업무 항목', value: '시범 집계' }, { key: 'count', label: '접수 건수', value: '42' }];
    const model = { target, fields, state: { phase: 'preview', previewExpiresAt: Date.now() + 30000 } };
    const noop = () => {};
    const panel = renderPcFillSurface(createPcFillSurface('inventory-pc-fill', model, ['start', 'cancel']),
      { start: noop, cancel: noop }, Date.now());
    if (!panel) throw new Error('PC 입력 승인 패널을 표시하지 못했습니다.');
    transcript.replaceChildren(panel);
  }
  return variant;
}
