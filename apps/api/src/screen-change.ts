import type { ScreenEditValue } from '../../../lib/composer-edit.mjs';
import { policyDocument } from '../../../lib/policy-document.mjs';

export type ScreenChangeAction = 'add' | 'edit' | 'delete' | 'restore';

export interface ChangePolicy {
  id: string;
  title: string;
  digest: string;
  source?: string;
  sourcePath?: string;
  screenId?: string;
  state: '등록 정책' | '승인 정책' | '정책 초안';
  linked: boolean;
}

export interface ScreenChange {
  action: ScreenChangeAction;
  description: string;
  instruction?: string;
  policy?: Pick<ChangePolicy, 'id' | 'title' | 'digest'>;
  elementEdit?: {
    operation: 'apply' | 'reset';
    component: string;
    label: string;
    selector: string;
    property: string;
    before: ScreenEditValue | null;
    after: ScreenEditValue | null;
  };
  scope: string[];
  inspected: number;
  references?: { path: string; sha256: string }[];
  findings: (Omit<ChangePolicy, 'source' | 'linked'> & {
    kind: 'conflict' | 'review';
    reason: string;
    scenario?: string;
  })[];
}

export const screenChangeLabel: Record<ScreenChangeAction, string> = {
  add: '화면 추가', edit: '화면 변경', delete: '화면 삭제', restore: '화면 복구',
};

const changeScope: Record<ScreenChangeAction, string[]> = {
  add: ['화면과 연결 경로를 구현하고, 표시 조건과 접근 권한을 확인합니다.'],
  edit: ['변경 전후 화면을 비교하고, 연결 정책의 표시·동작 조건을 확인합니다.'],
  delete: ['제품에서 화면과 진입 경로를 제거하고 대체 경로가 필요한지 확인합니다.',
    '화면을 사용하는 시나리오, 프로토타입과 테스트에서 제거하거나 대체할 범위를 확인합니다.'],
  restore: ['화면과 진입 경로를 복구하고, 기존 정책과 테스트를 다시 확인합니다.'],
};

const normalize = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const related = (left: string, right: string) => left === right && Boolean(left) ||
  Math.min(left.length, right.length) >= 5 && (left.includes(right) || right.includes(left));

function scenarios(source?: string) {
  const gherkin = source?.match(/^```(?:gherkin|feature)[^\S\n]*\r?\n([\s\S]*?)^```\s*$/m)?.[1] ?? source;
  const document = policyDocument(gherkin);
  if (!document) return [];
  type Section = (typeof document.sections)[number];
  function expand(sections: Section[], context: string[] = []): { title: string; conditions: string; outcomes: string }[] {
    const background = sections.flatMap(section => section.kind === 'background' ? section.steps.map(step => normalize(step.text)) : []);
    const conditions = [...context, ...background];
    return sections.flatMap(section => {
      if (section.kind === 'rule') return expand(section.sections, conditions);
      if (section.kind !== 'scenario') return [];
      const when = [...conditions];
      const then: string[] = [];
      let outcome = false;
      for (const step of section.steps) {
        if (step.label === '그러면') outcome = true;
        if (step.label === '조건' || step.label === '만일') outcome = false;
        const signature = [normalize(step.text), step.table, step.note];
        (outcome ? then : when).push(JSON.stringify(signature));
      }
      if (section.examples.length) when.push(JSON.stringify(section.examples.map(example => example.rows)));
      return [{ title: section.title, conditions: when.join('|'), outcomes: then.join('|') }];
    });
  }
  return expand(document.sections);
}

export function reviewScreenChange(action: ScreenChangeAction, title: string, description: string,
  candidates: ChangePolicy[], proposed?: { title: string; source: string }): ScreenChange {
  const proposedScenarios = scenarios(proposed?.source);
  const screenName = normalize(title);
  const names = [screenName, normalize(proposed?.title ?? '')];
  const findings: ScreenChange['findings'] = [];
  for (const { source, linked, ...policy } of candidates) {
    const existing = scenarios(source);
    const overlap = existing.find(scenario => proposedScenarios.some(proposal =>
      Boolean(proposal.conditions && proposal.conditions === scenario.conditions && proposal.outcomes &&
        scenario.outcomes && proposal.outcomes !== scenario.outcomes)));
    if (overlap) {
      findings.push({ ...policy, kind: 'conflict', scenario: overlap.title,
        reason: '같은 조건에서 다른 결과를 요구하는 시나리오가 있습니다.' });
      continue;
    }
    if (linked && action === 'delete') {
      findings.push({ ...policy, kind: 'conflict',
        reason: '화면을 제거하면 이 정책에서 사용하는 화면 경로가 사라집니다.' });
      continue;
    }
    const similarScenario = existing.find(scenario => proposedScenarios.some(proposal =>
      related(normalize(scenario.title), normalize(proposal.title))));
    const nameMatch = names.some(name => related(name, normalize(policy.title)));
    const referenced = screenName.length >= 5 && normalize(source ?? '').includes(screenName);
    if (linked || nameMatch || referenced || similarScenario) {
      findings.push({ ...policy, kind: 'review', scenario: similarScenario?.title,
        reason: linked ? '이 화면이나 원본 화면에 연결된 정책입니다.' : referenced
          ? '정책에 화면 이름이 언급됩니다.' : '정책 또는 시나리오 이름이 겹칩니다.' });
    }
  }
  findings.sort((left, right) => Number(right.kind === 'conflict') - Number(left.kind === 'conflict'));
  return { action, description, inspected: candidates.length, scope: changeScope[action], findings };
}
