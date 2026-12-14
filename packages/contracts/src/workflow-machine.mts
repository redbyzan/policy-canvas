export type WorkflowStateId = 'input' | 'error' | 'complete';
export type InputClass = 'empty' | 'whitespace' | 'valid';

interface WorkflowState {
  id: WorkflowStateId;
  label: string;
  error: boolean;
  complete: boolean;
}

export const stateEvent = 'policy-canvas:workflow-state';
export const workflowStates: WorkflowState[] = [
  { id: 'input', label: '입력 대기', error: false, complete: false },
  { id: 'error', label: '이름 오류', error: true, complete: false },
  { id: 'complete', label: '신청 완료', error: false, complete: true },
];
export const inputClasses: InputClass[] = ['empty', 'whitespace', 'valid'];
export const inputValues: Record<InputClass, string> = { empty: '', whitespace: '   ', valid: '테스트참가자01' };

export function nextWorkflowState(inputClass: InputClass): WorkflowStateId {
  return inputClass === 'valid' ? 'complete' : 'error';
}

export const workflowTransitions = workflowStates.flatMap(({ id: from }) =>
  inputClasses.map(inputClass => ({ from, inputClass, to: nextWorkflowState(inputClass) })));

const reviewCases: [id: string, label: string, inputs: InputClass[]][] = [
  ['empty', '빈 이름', ['empty']], ['whitespace', '공백만 입력', ['whitespace']],
  ['valid', '유효한 이름', ['valid']], ['retry', '오류 수정 후 재제출', ['empty', 'valid']],
];

export const verificationCases = reviewCases.map(([id, label, inputs]) => {
  const path: WorkflowStateId[] = ['input', ...inputs.map(nextWorkflowState)];
  const final = workflowStates.find(item => item.id === path.at(-1))!;
  return { id, label, inputs, path, values: inputs.map(item => inputValues[item]), expected: { error: final.error, complete: final.complete } };
});

export function classifyInput(value: string): InputClass {
  return value === '' ? 'empty' : value.trim() === '' ? 'whitespace' : 'valid';
}

export function parseStateEvent(data: unknown, channel: string) {
  if (!data || typeof data !== 'object' || typeof channel !== 'string') return;
  const { type, channel: eventChannel, seq, inputClass, from, to } = data as Record<string, unknown>;
  if (type !== stateEvent || eventChannel !== channel || typeof seq !== 'number' ||
      !Number.isSafeInteger(seq) || seq < 1) return;

  const input = inputClasses.find(item => item === inputClass);
  const source = workflowStates.find(item => item.id === from);
  if (!input || !source || to !== nextWorkflowState(input)) return;
  return { seq, inputClass: input, from: source.id, to };
}

export function validChannel(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
}
