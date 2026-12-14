import type { PolicyDocument, PolicyMarkdown } from '../../../../lib/policy-document.mjs';

type ParsedPolicy = PolicyDocument | PolicyMarkdown | null;

type ReviewApproval = { frameId: string; digest: string; source: string; inspection: string };

type Elements = {
  dialog: HTMLDialogElement;
  title: HTMLElement;
  contents: HTMLElement;
  closeButton: HTMLButtonElement;
  copyButton: HTMLButtonElement;
  copyStatus: HTMLElement;
  approvalFooter: HTMLElement;
  approvalMeta: HTMLElement;
  approvalError: HTMLElement;
  approveButton: HTMLButtonElement;
  reloadButton: HTMLButtonElement;
  approvedTitle: HTMLElement;
  policyTab: HTMLButtonElement;
};

type Host = {
  elements: Elements;
  collapsibleSources: HTMLElement[];
  renderPolicyDocument: (container: HTMLElement, policy: ParsedPolicy, source: string) => void;
  parsePolicy: (source: string) => Promise<{ document: ParsedPolicy }>;
  copyText: (value: string, trigger: HTMLElement) => Promise<void>;
  perform: (text: string, action: () => Promise<void>) => Promise<void>;
  isBusy: () => boolean;
  frameTitle: (frameId: string) => string;
  inspectionFor: (frameId: string) => ReviewApproval | undefined;
  canApprove: (frameId: string) => boolean;
  approve: (approval: ReviewApproval) => Promise<void>;
};

type Reader = { source: string; trigger?: HTMLElement };
type Job = { source: string | undefined; pending?: Promise<boolean> };

export function setupPolicyReader(host: Host) {
  const { dialog, contents, approveButton, reloadButton, approvalError } = host.elements;
  const documentRequests = new WeakMap<HTMLElement, Job>();
  const inlinePolicySources = new WeakMap<HTMLElement, string | undefined>();
  let reader: Reader | undefined;
  let documentApproval: ReviewApproval | undefined;

  async function showContents(container: HTMLElement, source: string | undefined): Promise<boolean> {
    const previous = documentRequests.get(container);
    if (previous && previous.source === source) return previous.pending ?? false;
    const job: Job = { source };
    documentRequests.set(container, job);
    if (!source) {
      container.replaceChildren();
      container.removeAttribute('aria-busy');
      return false;
    }
    container.setAttribute('aria-busy', 'true');
    container.textContent = '정책 내용을 불러오고 있습니다.';
    const renderCurrentSource = (parsed: ParsedPolicy) => {
      if (documentRequests.get(container) !== job) return false;
      host.renderPolicyDocument(container, parsed, source);
      return Boolean(container.textContent?.trim());
    };
    job.pending = host.parsePolicy(source).then(result => renderCurrentSource(result.document), () => {
      const rendered = renderCurrentSource(null);
      if (documentRequests.get(container) === job) documentRequests.delete(container);
      return rendered;
    }).finally(() => {
      if (!documentRequests.has(container) || documentRequests.get(container) === job) container.removeAttribute('aria-busy');
    });
    return job.pending;
  }

  function renderApproval(approval?: ReviewApproval) {
    documentApproval = approval;
    host.elements.approvalFooter.hidden = !approval;
    approvalError.hidden = true;
    reloadButton.hidden = true;
    if (!approval) return;
    host.elements.approvalMeta.textContent = [host.frameTitle(approval.frameId), '승인 대기',
      '검토할 버전 ' + approval.digest.slice(0, 12)].filter(Boolean).join(' · ');
    approveButton.disabled = true;
  }

  function showConflict() {
    approvalError.textContent = '승인되지 않았습니다. 현재 정책 버전을 다시 확인해 주세요.';
    approvalError.hidden = false;
    approveButton.disabled = true;
    reloadButton.hidden = false;
    reloadButton.focus();
  }

  function open(title: string | undefined, source: string | undefined, trigger?: HTMLElement, approval?: ReviewApproval) {
    if (!source) return;
    renderApproval(approval);
    host.elements.title.textContent = title || '정책 내용';
    host.elements.copyStatus.textContent = '';
    reader = { source, trigger };
    const readyToApprove = (rendered: boolean) => {
      if (!approval || documentApproval !== approval) return;
      if (rendered) approveButton.disabled = false;
      else showConflict();
    };
    void showContents(contents, source).then(readyToApprove, () => readyToApprove(false));
    dialog.showModal();
    contents.scrollTop = 0;
  }

  function setInline(container: HTMLElement, source?: string) {
    inlinePolicySources.set(container, source);
    if (container.closest('details')?.open !== false) void showContents(container, source);
  }

  for (const container of host.collapsibleSources) {
    const details = container.closest('details');
    details?.addEventListener('toggle', () => {
      if (details.open) void showContents(container, inlinePolicySources.get(container));
    });
  }

  host.elements.closeButton.addEventListener('click', () => dialog.close());
  reloadButton.addEventListener('click', () => location.reload());
  approveButton.addEventListener('click', () => {
    const target = documentApproval;
    if (host.isBusy() || !target) return;
    const viewed = host.inspectionFor(target.frameId);
    if (viewed !== target || !host.canApprove(target.frameId)) {
      showConflict();
      return;
    }
    approvalError.hidden = true;
    approveButton.disabled = true;
    let saved = false;
    void host.perform('선택한 화면의 정책을 승인하고 있습니다.', async () => {
      try {
        await host.approve(target);
        saved = true;
      } catch (caught) {
        if (documentApproval !== target) throw caught;
        const status = caught instanceof Error && 'status' in caught ? caught.status : undefined;
        if (status === 401 || status === 403 || status === 409) showConflict();
        else {
          approvalError.textContent = caught instanceof Error ? caught.message : String(caught);
          approvalError.hidden = false;
          approveButton.disabled = false;
          approveButton.focus();
        }
      }
    }).then(() => {
      if (saved && documentApproval === target && dialog.open && reader) {
        reader.trigger = host.elements.approvedTitle;
        dialog.close();
      }
    });
  });

  dialog.addEventListener('close', () => {
    documentApproval = undefined;
    host.elements.approvalFooter.hidden = true;
    const trigger = reader?.trigger;
    const focusTarget = trigger?.checkVisibility() && !('disabled' in trigger && trigger.disabled) ? trigger : host.elements.policyTab;
    focusTarget.focus({ preventScroll: true });
    reader = undefined;
  });
  host.elements.copyButton.addEventListener('click', async () => {
    if (!reader) return;
    const status = host.elements.copyStatus;
    try {
      await host.copyText(reader.source, host.elements.copyButton);
      status.textContent = '원문을 복사했습니다.';
    } catch {
      status.textContent = '원문을 복사하지 못했습니다. 다시 시도해 주세요.';
    }
  });

  return { open, setInline };
}
