import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { PolicyContent, type ParsedPolicy } from './document.tsx';

export type ReviewApproval = { frameId: string; digest: string; source: string; inspection: string };

export type PolicyReaderHost = {
  /** Static <dialog id="gherkin-document"> with its children already cleared. */
  dialog: HTMLDialogElement;
  /** Focus fallback after the dialog closes (the policy tab). */
  policyTab: HTMLElement;
  /** Focus target after a successful approval (the approved-policy title). */
  approvedTitle: HTMLElement;
  /** Collapsed inline viewers: parsed lazily when their <details> opens. */
  collapsibleSources: HTMLElement[];
  parsePolicy: (source: string) => Promise<{ document: ParsedPolicy }>;
  copyText: (value: string, trigger: HTMLElement) => Promise<void>;
  perform: (text: string, action: () => Promise<void>) => Promise<void>;
  isBusy: () => boolean;
  frameTitle: (frameId: string) => string;
  inspectionFor: (frameId: string) => ReviewApproval | undefined;
  canApprove: (frameId: string) => boolean;
  approve: (approval: ReviewApproval) => Promise<void>;
};

type Phase = 'loading' | 'ready';
type State = {
  open: boolean; title: string; source: string; phase: Phase; parsed: ParsedPolicy;
  approval?: ReviewApproval; pending: boolean; conflict: boolean; error: string; copyStatus: string;
};
const idle: State = { open: false, title: '', source: '', phase: 'loading', parsed: null, pending: false, conflict: false, error: '', copyStatus: '' };

type InlineDocument = { source?: string; root?: Root; retry: boolean };

export function mountPolicyReader(host: PolicyReaderHost) {
  const { dialog } = host;
  let state = idle;
  const listeners = new Set<() => void>();
  const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach(l => l()); };
  const subscribe = (l: () => void) => { listeners.add(l); return () => void listeners.delete(l); };

  let session = 0; // identifies one open(); stale parse/copy/approve results are ignored
  let trigger: HTMLElement | undefined;
  // Last successfully parsed source: reopening the same policy reuses it, a failed parse is retried.
  let cache: { source: string; parsed: ParsedPolicy } | undefined;

  function showConflict() {
    set({ conflict: true, error: '승인되지 않았습니다. 현재 정책 버전을 다시 확인해 주세요.' });
  }

  function open(title: string | undefined, requestedSource: string | undefined, opener?: HTMLElement, approval?: ReviewApproval) {
    const source = approval ? approval.source : requestedSource;
    if (!source?.trim()) return;
    const mine = ++session;
    trigger = opener;
    const cached = cache?.source === source ? cache : undefined;
    const alreadyOpen = dialog.open;
    flushSync(() => set({ open: true, title: title || '정책 내용', source, approval, conflict: false, error: '', copyStatus: '',
      phase: cached ? 'ready' : 'loading', parsed: cached ? cached.parsed : null }));
    if (!alreadyOpen) dialog.showModal();
    dialog.querySelector<HTMLElement>('#gherkin-document-title')?.focus({ preventScroll: true });
    if (!cached) {
      const finish = (parsed: ParsedPolicy, ok: boolean) => {
        if (session !== mine) return;
        if (ok) cache = { source, parsed };
        set({ parsed, phase: 'ready' });
      };
      host.parsePolicy(source).then(result => finish(result.document, true), () => finish(null, false));
    }
  }

  const inlineSources = new WeakMap<HTMLElement, string | undefined>();
  const inlineDocuments = new WeakMap<HTMLElement, InlineDocument>();
  function showInline(container: HTMLElement, source?: string) {
    const previous = inlineDocuments.get(container);
    if (previous && previous.source === source && !previous.retry) return;
    const root = previous?.root ?? (source ? createRoot(container) : undefined);
    const job = { source, root, retry: false };
    inlineDocuments.set(container, job);
    if (!source) {
      root?.render(null);
      container.removeAttribute('aria-busy');
      return;
    }
    container.setAttribute('aria-busy', 'true');
    root?.render('정책 내용을 불러오고 있습니다.');
    const render = (policy: ParsedPolicy) => {
      if (inlineDocuments.get(container) !== job) return false;
      root?.render(<PolicyContent policy={policy} source={source} />);
      container.removeAttribute('aria-busy');
      return true;
    };
    void host.parsePolicy(source).then(
      result => render(result.document),
      () => { if (render(null)) job.retry = true; },
    );
  }

  function setInline(container: HTMLElement, source?: string) {
    inlineSources.set(container, source);
    if (container.closest('details')?.open !== false) showInline(container, source);
  }
  for (const container of host.collapsibleSources) {
    const details = container.closest('details');
    details?.addEventListener('toggle', () => { if (details.open) showInline(container, inlineSources.get(container)); });
  }

  function approve() {
    const target = state.approval;
    if (!dialog.open || state.pending || host.isBusy() || !target || state.phase !== 'ready' || state.conflict) return;
    const viewed = host.inspectionFor(target.frameId);
    if (viewed !== target || !host.canApprove(target.frameId)) { showConflict(); return; }
    const mine = session;
    const current = () => session === mine && state.approval === target;
    set({ pending: true, error: '' });
    let saved = false;
    void host.perform('선택한 화면의 정책을 승인하고 있습니다.', async () => {
      try {
        await host.approve(target);
        saved = true;
      } catch (caught) {
        if (!current()) throw caught;
        const status = caught instanceof Error && 'status' in caught ? caught.status : undefined;
        if (status === 401 || status === 403 || status === 409) showConflict();
        else set({ error: caught instanceof Error ? caught.message : String(caught) });
      }
    }).finally(() => set({ pending: false })).then(() => {
      if (saved && current() && dialog.open) { trigger = host.approvedTitle; dialog.close(); }
    }, () => undefined);
  }

  async function copy(button: HTMLElement) {
    const mine = session;
    const { source } = state;
    if (!source) return;
    let message: string;
    try { await host.copyText(source, button); message = '원문을 복사했습니다.'; }
    catch { message = '원문을 복사하지 못했습니다. 다시 시도해 주세요.'; }
    if (session === mine && state.open) set({ copyStatus: message });
  }

  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    session++; // invalidates in-flight parse/copy; never approves
    const opener = trigger;
    trigger = undefined;
    set({ ...idle, pending: state.pending });
    const target = opener?.checkVisibility() && !('disabled' in opener && opener.disabled) ? opener : host.policyTab;
    target.focus({ preventScroll: true });
  });

  function Dialog() {
    const s = useSyncExternalStore(subscribe, () => state);
    const reload = useRef<HTMLButtonElement>(null);
    const approveButton = useRef<HTMLButtonElement>(null);
    const body = useRef<HTMLElement>(null);
    useLayoutEffect(() => { if (s.open && s.source) body.current?.scrollTo?.({ top: 0 }); }, [s.open, s.source]);
    useEffect(() => {
      if (s.conflict) reload.current?.focus();
      else if (s.error && !s.pending) approveButton.current?.focus();
    }, [s.conflict, s.error, s.pending]);
    const approval = s.approval;
    return <>
      <header className="gherkin-document-header">
        <div>
          <p className="screen-notes">정책 내용</p>
          <h2 id="gherkin-document-title" tabIndex={-1}>{s.title}</h2>
        </div>
        <div className="gherkin-document-actions">
          <button type="button" id="copy-gherkin-source" className="secondary"
            onClick={event => void copy(event.currentTarget)}>원문 복사</button>
          <button type="button" id="close-gherkin-document" className="tool" onClick={() => dialog.close()}>닫기</button>
        </div>
      </header>
      <p className="screen-notes gherkin-copy-status" id="gherkin-copy-status" role="status">{s.copyStatus}</p>
      <article id="gherkin-document-scroll" className="policy-document-content" tabIndex={0} aria-label="정책 문서" ref={body}
        aria-busy={s.open && s.phase === 'loading' ? true : undefined}>
        {s.open && (s.phase === 'loading' ? '정책 내용을 불러오고 있습니다.' : <PolicyContent policy={s.parsed} source={s.source} />)}
      </article>
      <footer className="gherkin-approval" id="gherkin-approval" hidden={!approval}>
        <p className="screen-notes" id="gherkin-approval-meta">{approval ? [host.frameTitle(approval.frameId), '승인 대기',
          '검토할 버전 ' + approval.digest.slice(0, 12)].filter(Boolean).join(' · ') : ''}</p>
        <p className="screen-notes canvas-create-error" id="gherkin-approval-error" role="alert" hidden={!s.error}>{s.error}</p>
        <button type="button" id="reload-policy-review" className="secondary" hidden={!s.conflict} ref={reload}
          onClick={() => location.reload()}>현재 버전 확인</button>
        <button type="button" id="approve-in-document" className="primary" ref={approveButton}
          disabled={!approval || s.phase !== 'ready' || s.conflict || s.pending} onClick={approve}>이 버전 승인</button>
      </footer>
    </>;
  }

  const root = createRoot(dialog);
  flushSync(() => root.render(<Dialog />));
  return { open, setInline };
}
export type PolicyReaderMount = ReturnType<typeof mountPolicyReader>;
