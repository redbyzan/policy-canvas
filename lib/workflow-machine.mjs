// Pure, dependency-free state machine shared by the server, the sandboxed runtime and the browser.
export const stateEvent = 'policy-canvas:workflow-state';
// Authoritative three-state machine for the built-in form; resubmission is allowed from every state.
export const workflowStates = [
  { id: 'input', label: '입력 대기', error: false, complete: false },
  { id: 'error', label: '이름 오류', error: true, complete: false },
  { id: 'complete', label: '신청 완료', error: false, complete: true },
];
export const inputClasses = ['empty', 'whitespace', 'valid'];
export const inputValues = { empty: '', whitespace: '   ', valid: '테스트참가자01' };
export const nextWorkflowState = inputClass => inputClass === 'valid' ? 'complete' : 'error';
export const workflowTransitions = workflowStates.flatMap(({ id: from }) =>
  inputClasses.map(inputClass => ({ from, inputClass, to: nextWorkflowState(inputClass) })));
const reviewCases = [
  ['empty', '빈 이름', ['empty']], ['whitespace', '공백만 입력', ['whitespace']],
  ['valid', '유효한 이름', ['valid']], ['retry', '오류 수정 후 재제출', ['empty', 'valid']],
];
export const verificationCases = reviewCases.map(([id, label, inputs]) => {
  const path = inputs.reduce((states, inputClass) => [...states, nextWorkflowState(inputClass)], ['input']);
  const final = workflowStates.find(item => item.id === path.at(-1));
  return { id, label, inputs, path, values: inputs.map(item => inputValues[item]), expected: { error: final.error, complete: final.complete } };
});
export const classifyInput = value => value === '' ? 'empty' : value.trim() === '' ? 'whitespace' : 'valid';
// Accepts only a well-formed, non-PII state event: input class and before/after state, bound to this navigation.
export function parseStateEvent(data, channel) {
  if (!data || typeof data !== 'object' || data.type !== stateEvent || data.channel !== channel || typeof channel !== 'string' ||
      !Number.isSafeInteger(data.seq) || data.seq < 1 || !inputClasses.includes(data.inputClass) ||
      !workflowStates.some(item => item.id === data.from) || data.to !== nextWorkflowState(data.inputClass)) return;
  return { seq: data.seq, inputClass: data.inputClass, from: data.from, to: data.to };
}

export const validChannel = value => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
