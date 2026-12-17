import type { WorkflowFrameMessage, WorkflowVerifyCommand } from '../frame-messages.mjs';
import { classifyInput, nextWorkflowState, stateEvent, verificationCases } from '../workflow-machine.mjs';
import type { InputClass, WorkflowStateId } from '../workflow-machine.mjs';

type RuntimeCase = { id: string; values: string[] };
type RuntimeNames = { verifyRequest: WorkflowVerifyCommand['type']; verifyResponse: 'policy-canvas:prototype-verification';
  stateEvent: typeof stateEvent };

// Serialized into the browser with toString(): everything it uses must be a parameter or a global.
function installWorkflowRuntime(classify: (value: string) => InputClass, nextState: (inputClass: InputClass) => WorkflowStateId,
  cases: RuntimeCase[], names: RuntimeNames): void {
  const form = document.getElementById('workflow-form') as HTMLFormElement;
  const input = document.getElementById('applicant-name') as HTMLInputElement;
  const button = document.getElementById('workflow-submit') as HTMLButtonElement;
  const error = document.getElementById('name-error') as HTMLElement;
  const done = document.getElementById('apply-done') as HTMLElement;
  const idle = document.getElementById('workflow-idle') as HTMLElement;
  const channel = new URLSearchParams(location.search).get('channel');
  let reviewing = false;
  let current: WorkflowStateId = 'input';
  let seq = 0;

  const reset = (): void => {
    input.value = ''; error.hidden = true; done.hidden = true; idle.hidden = false;
    current = 'input'; input.removeAttribute('aria-invalid');
  };
  form.addEventListener('submit', event => {
    event.preventDefault();
    idle.hidden = true;
    const inputClass = classify(input.value);
    const from = current;
    current = nextState(inputClass);
    if (current === 'complete') {
      error.hidden = true; input.removeAttribute('aria-invalid'); done.hidden = false;
    } else {
      error.hidden = false; done.hidden = true; input.setAttribute('aria-invalid', 'true');
      if (!reviewing) input.focus();
    }
    if (!reviewing && channel) {
      const message: WorkflowFrameMessage = { type: names.stateEvent, channel, seq: ++seq, inputClass, from, to: current };
      parent.postMessage(message, '*');
    }
  });
  const submit = (value: string): void => {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    button.click();
  };
  addEventListener('message', event => {
    const data = event.data as Partial<WorkflowVerifyCommand> | null | undefined;
    if (event.source !== parent || !data || data.type !== names.verifyRequest || data.channel !== (channel as string | undefined) ||
        typeof data.runId !== 'string' || data.runId.length > 80) return;
    const observations: { id: string; error: boolean; complete: boolean }[] = [];
    const visible = (element: HTMLElement): boolean => !element.hidden && element.getClientRects().length > 0;
    const saved = { value: input.value, invalid: input.getAttribute('aria-invalid'), error: error.hidden,
      done: done.hidden, idle: idle.hidden, current };
    reviewing = true;
    for (const item of cases) {
      reset();
      item.values.forEach(submit);
      observations.push({ id: item.id, error: visible(error), complete: visible(done) });
    }
    input.value = saved.value; error.hidden = saved.error; done.hidden = saved.done; idle.hidden = saved.idle;
    current = saved.current;
    if (saved.invalid === null) input.removeAttribute('aria-invalid'); else input.setAttribute('aria-invalid', saved.invalid);
    reviewing = false;
    const message: WorkflowFrameMessage = { type: names.verifyResponse, runId: data.runId, channel, observations };
    parent.postMessage(message, '*');
  });
}

export function workflowRuntimeSource(): string {
  const names: RuntimeNames = { verifyRequest: 'policy-canvas:verify-prototype',
    verifyResponse: 'policy-canvas:prototype-verification', stateEvent };
  const cases = verificationCases.map(({ id, values }) => ({ id, values }));
  return `(${installWorkflowRuntime.toString()})(${classifyInput.toString()},${nextWorkflowState.toString()},` +
    `${JSON.stringify(cases)},${JSON.stringify(names)});`;
}
