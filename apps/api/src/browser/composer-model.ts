import type { ModelProvider } from '../../../../lib/canvas-ai.mjs';

/** One model the server offers through /api/models. */
export type ComposerModel = {
  id: string;
  provider?: ModelProvider;
  label: string;
  default?: boolean;
  reasoningEfforts?: string[];
  defaultReasoningEffort?: string;
};
export type ModelsResponse = { status: string; models: ComposerModel[]; providers?: Record<ModelProvider, string> };
export type ModelPickerSelection = {
  model: string;
  effort: string;
  label: string;
  efforts: { id: string; label: string }[];
  defaultEffortLabel: string;
};
type EffortStorage = Pick<Storage, 'getItem'>;

const effortLabels = new Map<string, string>(Object.entries({
  none: '없음', minimal: '최소', low: '낮음', medium: '중간', high: '높음', xhigh: '매우 높음', max: '최대', ultra: '울트라',
}));
const providerNames = { codex: 'Codex', 'claude-code': 'Claude Code' };
const providerStatuses = new Map<string, string>(Object.entries({
  'signed-out': '로그인 필요', 'not-installed': '설치 필요', 'update-required': '업데이트 필요',
  'unsupported-account': '구독 계정 로그인 필요', empty: '사용할 모델 없음', unavailable: '연결 확인 필요',
}));
export function modelProviders(statuses: ModelsResponse['providers']) {
  if (!statuses) return undefined;
  return (Object.keys(providerNames) as ModelProvider[]).map(id => ({
    id, label: providerNames[id],
    status: statuses[id] === 'ready' ? '' : providerStatuses.get(statuses[id]) ?? '연결 확인 필요',
  }));
}

export const modelStorageKey = 'policy-canvas.model';
export const modelEffortKey = (model: string) => 'policy-canvas.reasoning-effort.' + model;
export const effortLabel = (effort: string) => effortLabels.get(effort) ?? effort;
export const labelWithEffort = (label: string, effort: string) => effort ? label + ' · ' + effortLabel(effort) : label;
export const modelStatusLabel = (status: string) =>
  status === 'ready' ? 'AI 연결됨' : 'AI 모델 연결 필요';
export const modelsReady = (data: ModelsResponse) => data.status === 'ready' && data.models.length > 0;

/** The picker view for a model; a stored effort applies only while the model still supports it. */
export function modelSelection(model: ComposerModel | undefined, storage: EffortStorage, fallback = '모델 연결 필요'): ModelPickerSelection {
  const supported = model?.reasoningEfforts ?? [];
  const defaultEffort = model?.defaultReasoningEffort;
  const saved = model && supported.length ? storage.getItem(modelEffortKey(model.id)) : null;
  const effort = saved !== null && supported.includes(saved) ? saved : '';
  return {
    model: model?.id ?? '', effort,
    label: labelWithEffort(model?.label ?? fallback, effort),
    efforts: supported.map(id => ({ id, label: effortLabel(id) })),
    defaultEffortLabel: defaultEffort ? '모델 기본값 · ' + effortLabel(defaultEffort) : '모델 기본값',
  };
}

const negativeRequest = /않|말(고|아|자)|하지|싫|취소|아니|없이|지 ?마/;
const explicitCreate = /정책.{0,12}(만들|작성|써)/;

export function requestedPolicyDraft(text: string) {
  return explicitCreate.test(text) && !negativeRequest.test(text);
}

export function newDialogueId(random: Pick<Crypto, 'getRandomValues'> = crypto) {
  return Array.from(random.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
}
