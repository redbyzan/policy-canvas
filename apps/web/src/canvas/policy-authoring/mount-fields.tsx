import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { PolicyFields } from './fields.tsx';

/** Renders the five uncontrolled fields into an existing container (e.g. fieldset#unlinked-policy-fields). */
export function mountPolicyFields({ container, idPrefix = 'unlinked-policy-' }: { container: HTMLElement; idPrefix?: string }) {
  const root = createRoot(container);
  flushSync(() => root.render(<PolicyFields idPrefix={idPrefix} />));
}
