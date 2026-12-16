import type { ChangeEvent } from 'react';
import type { PolicyFieldName, PolicyInput } from '../../../../../lib/canvas-policy-authoring.mjs';

export type { PolicyFieldName, PolicyInput } from '../../../../../lib/canvas-policy-authoring.mjs';

export const policyFieldNames = ['title', 'scenario', 'given', 'when', 'then'] as const;
export type PolicyValues = Record<PolicyFieldName, string>;

export const emptyPolicyValues: PolicyValues = { title: '', scenario: '', given: '', when: '', then: '' };

const definitions: ReadonlyArray<{ name: PolicyFieldName; label: string; rows: number; maxLength: number; placeholder?: string }> = [
  { name: 'title', label: '정책 제목', rows: 2, maxLength: 90 },
  { name: 'scenario', label: '시나리오 이름', rows: 2, maxLength: 100 },
  { name: 'given', label: '조건', rows: 3, maxLength: 280, placeholder: '어떤 상태에서 시작합니까?' },
  { name: 'when', label: '사용자 행동', rows: 3, maxLength: 280, placeholder: '사용자가 어떤 동작을 합니까?' },
  { name: 'then', label: '기대 결과', rows: 3, maxLength: 280, placeholder: '어떤 결과가 나타납니까?' },
];

/** The five-field draft form body. Controlled when `values` is given, otherwise native uncontrolled. */
export function PolicyFields({ idPrefix, values, onChange }: {
  idPrefix: string; values?: PolicyValues; onChange?: (name: PolicyFieldName, value: string) => void;
}) {
  return <>{definitions.map(({ name, label, ...constraints }) => (
    <label key={name}>{label}
      <textarea id={idPrefix + name} name={name} required {...constraints}
        {...(values ? { value: values[name], onChange: (event: ChangeEvent<HTMLTextAreaElement>) => onChange?.(name, event.target.value) } : {})} />
    </label>
  ))}</>;
}

export function policyValues(input: PolicyInput = {}): PolicyValues {
  return Object.fromEntries(policyFieldNames.map(name => [name, input[name] ?? ''])) as PolicyValues;
}
