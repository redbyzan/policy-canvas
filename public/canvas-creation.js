import {
  board,
  boardAction,
  notice,
  projectUrl,
  refreshWorkspaceSession,
  request,
  reviewTimeFormat,
  ui,
  work,
} from './canvas-context.js';
import { activity, conversationState, navigationState, policyState, workspaceState } from './canvas-state.js';

export function createCreation({
  conversationsCommands,
  navigationCommands,
  outboxCommands,
  policyCommands,
  reviewCommands,
  shellCommands,
}) {
  let screenRegistrationId;
  let policyRegistrationId;
  const creationSections = ui['screen-creation-sections'];
  const screenCreationDialog = ui['new-canvas-screen-dialog'];
  const policyCreationDialog = ui['new-canvas-policy-dialog'];
  const unlinkedPoliciesDialog = ui['unlinked-policies-dialog'];
  const deletedScreensDialog = ui['deleted-screens-dialog'];
  const screenChangeDialog = ui['screen-change-dialog'];
  const policyFields = ui['policy-fields-template'].content;

  function unlinkedPolicyOptions() {
    return Object.values(workspaceState.state.unlinkedPolicyDrafts ?? {}).map(policy => new Option(policy.title, policy.id));
  }

  function renderCreationControls() {
    const hasCanvasContent = navigationState.frames.size > 0 || Object.keys(workspaceState.state.canvasFiles ?? {}).length > 0;
    ui['screens-toggle'].disabled = !navigationState.frames.size;
    for (const id of ['zoom-out', 'zoom-in', 'fit-menu-toggle']) ui[id].disabled = !hasCanvasContent;
    ui['fit-screen'].disabled = !navigationState.frames.has(navigationState.selected);
    ui['canvas-file-upload'].disabled = !workspaceState.requestKey || board.hidden || activity.busy;
    ui['new-canvas-screen'].disabled = ui['frame-create-screen'].disabled = !workspaceState.requestKey || activity.busy;
    ui['start-project-policy'].disabled = !workspaceState.requestKey || activity.busy;
    ui['frame-start-policy'].disabled = !workspaceState.requestKey || activity.busy;
    ui['new-canvas-policy'].disabled = !workspaceState.requestKey || activity.busy;
    ui['screen-management'].hidden = !navigationState.frames.has(navigationState.selected);
    ui['delete-screen'].disabled = activity.busy;
    ui['open-deleted-screens'].disabled = !workspaceState.requestKey || activity.busy;
    const deletedCount = Object.keys(workspaceState.state.deletedScreens ?? {}).length;
    renderDeletedScreensOpener(deletedCount);
    const unlinkedCount = Object.keys(workspaceState.state.unlinkedPolicyDrafts ?? {}).length;
    ui['open-unlinked-policies'].hidden = !unlinkedCount;
    ui['open-unlinked-policies'].disabled = activity.busy;
    ui['open-unlinked-policies'].textContent = '연결 대기 정책 ' + unlinkedCount;
    ui['create-screen-with-ai'].hidden = !workspaceState.screenAuthoring || !navigationState.frames.has(navigationState.selected);
    ui['create-screen-with-ai'].disabled = !conversationState.ready || activity.busy;
  }

  function updateCreationSections() {
    const sections = Array.from(creationSections.children);
    sections.forEach((section, index) => {
      section.querySelector('legend').textContent = '섹션 ' + (index + 1);
      section.querySelector('.remove-screen-creation-section').hidden = sections.length === 1;
    });
    ui['add-screen-creation-section'].disabled = sections.length >= 6;
  }

  function addCreationSection(focus = false) {
    if (creationSections.children.length >= 6) return;
    const section = ui['screen-creation-section-template'].content.firstElementChild.cloneNode(true);
    section.querySelector('.remove-screen-creation-section').addEventListener('click', () => {
      const next = section.nextElementSibling ?? section.previousElementSibling;
      section.remove();
      updateCreationSections();
      next?.querySelector('input').focus();
    });
    creationSections.append(section);
    updateCreationSections();
    if (focus) section.querySelector('input').focus();
  }

  function openScreenCreation(policyId = '') {
    ui['create-canvas-screen'].hidden = !workspaceState.screenAuthoring;
    ui['screen-creation-unavailable'].hidden = Boolean(workspaceState.screenAuthoring);
    ui['screen-creation-design'].textContent = workspaceState.projectDesign ? workspaceState.projectDesign.label + ' 디자인 시스템을 적용합니다.' : '';
    ui['create-canvas-screen'].reset();
    const policies = unlinkedPolicyOptions();
    ui['screen-creation-policy-label'].hidden = !policies.length;
    ui['screen-creation-policy'].replaceChildren(new Option('연결하지 않음', ''), ...policies);
    ui['screen-creation-policy'].value = policyId;
    creationSections.replaceChildren();
    addCreationSection();
    ui['screen-creation-error'].hidden = true;
    screenRegistrationId = 'manual-' + crypto.randomUUID().replaceAll('-', '');
    screenCreationDialog.showModal();
  }

  function withCreationFeedback(action, error, submit, close) {
    if (activity.busy) return;
    error.hidden = true;
    submit.disabled = true;
    close.disabled = true;
    return shellCommands.perform('', async () => {
      try { await action(); }
      catch (failure) {
        error.textContent = failure.message;
        error.hidden = false;
      } finally {
        submit.disabled = false;
        close.disabled = false;
      }
    });
  }

  function withScreenCreationFeedback(action) {
    withCreationFeedback(action, ui['screen-creation-error'], ui['save-new-canvas-screen'], ui['close-new-canvas-screen']);
  }

  function openRegisteredScreen(id, digest) {
    const params = new URLSearchParams({ screen: id });
    if (digest) {
      params.set('panel', 'policy');
      params.set('draft', digest);
    }
    location.assign(projectUrl('/?' + params));
  }

  const changeActions = {
    add: '화면 등록', edit: '변경 적용', delete: '화면 삭제', restore: '화면 복구',
  };

  let pendingScreenChange;

  function updateScreenChangePolicy() {
    const options = pendingScreenChange?.preview.policyOptions;
    const selected = options?.find(policy => policy.id === ui['screen-change-policy'].value);
    const disabled = Boolean(options && !selected);
    ui['confirm-screen-change'].disabled = ui['apply-and-open-development'].disabled = disabled;
    const source = selected?.id === 'workspace:approved' ? work(pendingScreenChange.payload.frameId).draft?.source
      : workspaceState.policies.get(selected?.id)?.markdown;
    ui['screen-change-policy-review'].hidden = !source;
    ui['screen-change-policy-source'].textContent = source ?? '';
    const { frameId, designRevision } = pendingScreenChange?.payload ?? {};
    const draftAction = ui['screen-change-policy-draft'];
    draftAction.hidden = !(frameId && designRevision);
    draftAction.textContent = policyCommands.savedAuthoringDraft(frameId) ? '저장된 정책 초안 열기'
      : frameId && policyCommands.approved(frameId) ? '이 시안으로 정책 수정 초안 만들기' : '이 시안으로 정책 초안 만들기';
    draftAction.disabled = activity.busy;
  }

  function renderChangeScope(container, change) {
    const summary = document.createElement('p');
    summary.className = 'screen-change-summary';
    const conflicts = change.findings.filter(item => item.kind === 'conflict').length;
    const count = change.findings.length - conflicts;
    summary.textContent = '정책 ' + change.inspected + '개 검사' + (change.findings.length
      ? ' · 충돌 후보 ' + conflicts + '개 · 영향 확인 ' + count + '개'
      : ' · 일치하는 충돌 후보 없음');

    const heading = document.createElement('h3');
    heading.textContent = '개발 작업 범위';
    const tasks = document.createElement('ul');
    tasks.className = 'screen-change-tasks';
    for (const text of change.scope) {
      const task = document.createElement('li');
      task.textContent = text;
      tasks.append(task);
    }
    container.replaceChildren(summary, heading, tasks);
    if (change.references?.length) {
      const files = document.createElement('details');
      const label = document.createElement('summary');
      label.textContent = '화면 등록 근거 파일 ' + change.references.length + '개';
      const list = document.createElement('ul');
      list.className = 'screen-change-tasks';
      for (const { path } of change.references) {
        const file = document.createElement('li');
        file.textContent = path;
        list.append(file);
      }
      files.append(label, list);
      container.append(files);
    }
    if (!change.findings.length) return;
    const findings = document.createElement('ul');
    findings.className = 'screen-change-findings';
    findings.setAttribute('aria-label', '범위에 포함된 기존 정책');
    for (const finding of change.findings) {
      const item = document.createElement('li');
      const title = document.createElement('strong');
      title.textContent = finding.title;
      const status = document.createElement('span');
      status.className = 'screen-change-kind';
      status.dataset.kind = finding.kind;
      status.textContent = finding.kind === 'conflict' ? '충돌 후보' : '영향 확인';
      const description = document.createElement('p');
      description.className = 'screen-notes';
      description.textContent = [finding.state, finding.scenario, finding.reason].filter(Boolean).join(' · ');
      item.append(status, title, description);
      if (finding.sourcePath) {
        const source = document.createElement('p');
        source.className = 'screen-notes';
        source.textContent = '정책 원문 · ' + finding.sourcePath;
        item.append(source);
      }
      if (finding.screenId && navigationState.frames.has(finding.screenId)) {
        const link = document.createElement('a');
        link.href = projectUrl('/?' + new URLSearchParams({ screen: finding.screenId, panel: 'policy' }));
        link.target = '_blank';
        link.rel = 'noopener';
        link.textContent = '정책 화면 열기';
        item.append(link);
      }
      findings.append(item);
    }
    container.append(findings);
  }

  function renderScreenChangeReview({ title, change, policyOptions }, keepInstruction = false) {
    const select = ui['screen-change-policy'];
    const previous = keepInstruction ? select.value : '';
    const linked = policyOptions?.filter(policy => policy.linked);
    ui['screen-change-policy-field'].hidden = !policyOptions;
    ui['screen-change-policy-hint'].textContent = policyOptions?.length
      ? '선택한 정책을 이 시안에 연결하고 확정합니다.'
      : '정책 탭에서 정책을 작성하고 승인하면 이 시안을 확정할 수 있습니다.';
    select.hidden = !policyOptions?.length;
    select.replaceChildren(new Option('정책을 선택하세요', ''), ...(policyOptions ?? []).map(policy =>
      new Option(policy.title + (policy.linked ? ' · 연결됨' : ''), policy.id)));
    ui['screen-change-policy-review'].open = false;
    select.value = policyOptions?.some(policy => policy.id === previous) ? previous : linked?.length === 1 ? linked[0].id : '';
    updateScreenChangePolicy();
    ui['screen-change-title'].textContent = policyOptions ? '시안 확정' : changeActions[change.action] + ' 전 정책 검토';
    ui['screen-change-name'].textContent = title;
    ui['screen-change-description'].textContent = outboxCommands.screenChangeDescription(change);
    ui['screen-change-error'].hidden = true;
    const elementEdit = Boolean(change.elementEdit);
    ui['screen-change-instruction-field'].hidden = !elementEdit;
    if (!keepInstruction) ui['screen-change-instruction'].value = '';
    ui['apply-and-open-development'].hidden = !elementEdit;
    const confirm = ui['confirm-screen-change'];
    confirm.textContent = policyOptions ? '정책 연결하고 시안 확정' : '범위 확인 후 ' + changeActions[change.action];
    confirm.classList.toggle('screen-delete-button', change.action === 'delete');
    confirm.classList.toggle('primary', change.action !== 'delete' && !elementEdit);
    confirm.classList.toggle('secondary', change.action === 'delete' || elementEdit);
    renderChangeScope(ui['screen-change-scope'], change);
  }

  function reviewCanvasChange(path, payload, afterSave, sourceError, prepare) {
    return shellCommands.perform('정책과의 충돌을 확인하고 있습니다.', async () => {
      if (sourceError) sourceError.hidden = true;
      try {
        await prepare?.();
        const revision = workspaceState.state.revision;
        const preview = await request('/api/screen-change-preview', { ...payload, revision, operation: path });
        notice('');
        if (!preview.change) {
          await afterSave(preview);
          return;
        }
        pendingScreenChange = { path, payload, revision, preview, afterSave };
        renderScreenChangeReview(preview);
        screenChangeDialog.showModal();
      } catch (error) {
        if (!sourceError) throw error;
        notice('');
        sourceError.textContent = error.message;
        sourceError.hidden = false;
      }
    }).then(updateScreenChangePolicy);
  }

  async function confirmScreenChange(review, instruction, policyId) {
    const { path, payload } = review;
    const submit = ({ revision, preview }) => {
      const policy = preview.policyOptions?.find(option => option.id === policyId);
      return request(path, { ...payload, revision, reviewVersion: preview.version, instruction,
        ...(policy && { policyId: policy.id, policyDigest: policy.digest }) });
    };
    try { return await submit(review); }
    catch (error) {
      if (error.code !== 'workspace_session_changed') throw error;
      const revision = await refreshWorkspaceSession();
      const preview = await request('/api/screen-change-preview', { ...payload, revision, operation: path });
      if (!preview.change) throw new Error('변경할 시안이 바뀌었습니다. 현재 시안을 다시 열어 확인해 주세요.');
      const refreshed = { ...review, revision, preview };
      pendingScreenChange = refreshed;
      if (preview.fingerprint && preview.fingerprint === review.preview.fingerprint) return submit(refreshed);
      renderScreenChangeReview(preview, true);
      throw new Error('세션이 갱신되는 동안 검토 내용이 변경되었습니다. 새 범위를 확인한 뒤 적용해 주세요.');
    }
  }

  function renderDeletedScreensOpener(count) {
    const badge = ui['deleted-screens-count'];
    badge.hidden = !count;
    badge.textContent = count > 99 ? '99+' : String(count);
    ui['open-deleted-screens'].setAttribute('aria-label', count ? '삭제한 화면 ' + count + '개' : '삭제한 화면');
  }

  function deletedScreenItem(frameId, entry) {
    const title = entry.title || frameId;
    const item = document.createElement('li');
    item.className = 'deleted-screen';
    item.dataset.state = entry.restorable ? 'restorable' : 'unavailable';
    const glyph = document.createElement('span');
    glyph.className = 'deleted-screen-glyph';
    glyph.setAttribute('aria-hidden', 'true');
    const details = document.createElement('div');
    details.className = 'deleted-screen-details';
    const name = document.createElement('p');
    name.className = 'deleted-screen-name';
    name.textContent = title;
    details.append(name);
    const meta = document.createElement('p');
    meta.className = 'deleted-screen-meta';
    const date = new Date(entry.deletedAt);
    if (Number.isFinite(date.getTime())) {
      const time = document.createElement('time');
      time.dateTime = date.toISOString();
      time.textContent = reviewTimeFormat.format(date);
      meta.append(time, ' 삭제');
    } else meta.textContent = '삭제 시각 기록 없음';
    details.append(meta);
    item.append(glyph, details);
    if (!entry.restorable) {
      const reason = document.createElement('p');
      reason.className = 'deleted-screen-reason';
      reason.textContent = '복구 불가 · 원본 화면 파일이 없어 기록만 남아 있습니다.';
      details.append(reason);
      return item;
    }
    const restore = document.createElement('button');
    restore.type = 'button';
    restore.className = 'secondary deleted-screen-restore';
    restore.textContent = '복구';
    restore.setAttribute('aria-label', title + ' 복구');
    restore.addEventListener('click', () => {
      if (activity.busy) return;
      const error = ui['restore-screen-error'];
      item.append(error);
      void reviewCanvasChange('/api/restore-screen', { frameId }, restored => {
        deletedScreensDialog.close();
        openRegisteredScreen(restored.frameId);
      }, error);
    });
    item.append(restore);
    return item;
  }

  const singleLine = text => text.trim().replace(/\s*[\r\n]+\s*/g, ' ');

  function hasPolicyDraft(id) { return Boolean(work(id).draft && !policyCommands.approved(id)); }

  function renderPolicyCreationChoice() {
    const id = ui['new-policy-screen'].value;
    const existing = hasPolicyDraft(id);
    ui['unlinked-policy-fields'].hidden = ui['unlinked-policy-fields'].disabled = Boolean(id);
    ui['begin-new-canvas-policy'].textContent = id ? existing ? '기존 초안 열기' : '정책 초안 작성' : '정책 초안 저장';
    ui['new-policy-screen-status'].textContent = !id ? '프로젝트에 먼저 저장하고 화면이 준비되면 연결할 수 있습니다.' :
      existing ? '이 화면에는 이미 검토 중인 초안이 있습니다.' : '작성한 정책은 이 화면에 초안으로 저장됩니다.';
  }

  function openUnlinkedPolicies(policyId) {
    const policies = ui['unlinked-policy-select'];
    policies.replaceChildren(...unlinkedPolicyOptions());
    if (policyId) policies.value = policyId;
    const eligible = Array.from(navigationState.frames.values()).filter(frame => !hasPolicyDraft(frame.id));
    const picker = ui['unlinked-policy-frame'];
    picker.replaceChildren(...eligible.map(frame => new Option(frame.title, frame.id)));
    if (eligible.some(frame => frame.id === navigationState.selected)) picker.value = navigationState.selected;
    ui['unlinked-policy-frame-label'].hidden = picker.disabled = !eligible.length;
    ui['attach-unlinked-policy-submit'].hidden = !eligible.length;
    ui['unlinked-policy-no-frames'].hidden = Boolean(eligible.length);
    ui['unlinked-policy-error'].hidden = true;
    unlinkedPoliciesDialog.showModal();
  }

  function startProjectPolicy(event) {
    const fromEmptyState = event.currentTarget === ui['frame-start-policy'];
    const errorElement = ui['frame-start-error'];
    errorElement.hidden = true;
    void shellCommands.perform('', async () => {
      try {
        const result = await request('/api/conversations', { start: 'project-policy' });
        workspaceState.state = result.state;
        location.assign(conversationsCommands.conversationLocation(workspaceState.state.conversations[result.conversationId]));
      } catch (error) {
        if (!fromEmptyState) throw error;
        errorElement.textContent = error.message;
        errorElement.hidden = false;
      }
    });
  }

  function mount() {
    ui['policy-editor'].querySelector('h2').after(policyFields.cloneNode(true));

    ui['unlinked-policy-fields'].append(policyFields.cloneNode(true));

    ui['add-screen-creation-section'].addEventListener('click', () => addCreationSection(true));

    ui['new-canvas-screen'].addEventListener('click', () => openScreenCreation());

    ui['close-new-canvas-screen'].addEventListener('click', () => { if (!activity.busy) screenCreationDialog.close(); });

    screenCreationDialog.addEventListener('cancel', event => { if (activity.busy) event.preventDefault(); });

    ui['cancel-screen-change'].addEventListener('click', () => { if (!activity.busy) screenChangeDialog.close(); });

    screenChangeDialog.addEventListener('cancel', event => { if (activity.busy) event.preventDefault(); });

    screenChangeDialog.addEventListener('close', () => { pendingScreenChange = undefined; });
    ui['screen-change-policy'].addEventListener('change', updateScreenChangePolicy);
    ui['screen-change-open-policy'].addEventListener('click', () => {
      if (activity.busy || !pendingScreenChange) return;
      const { frameId, designRevision } = pendingScreenChange.payload;
      const record = work(frameId);
      const area = [record.screenEdit, ...(record.screenEditArchive ?? [])].find(edit => edit?.designRevision === designRevision);
      const request = area?.history.findLast(message => message.policyRequest)?.policyRequest;
      screenChangeDialog.close();
      if (request) policyCommands.openRequestedPolicy(request);
      else policyCommands.openPolicyAction();
    });

    ui['screen-change-policy-draft'].addEventListener('click', () => {
      if (activity.busy || !pendingScreenChange) return;
      const { frameId, designRevision, policyRequestId } = pendingScreenChange.payload;
      if (!frameId || !designRevision) return;
      const saved = policyCommands.savedAuthoringDraft(frameId);
      // Closing only cancels this review; the persisted HTML preview stays reachable from the canvas.
      screenChangeDialog.close();
      policyCommands.startPolicyAuthoring({ frameId, designRevision, policyRequestId, generate: !saved, revise: policyCommands.approved(frameId) });
    });

    ui['screen-change-form'].addEventListener('submit', event => {
      event.preventDefault();
      if (!pendingScreenChange) return;
      const review = pendingScreenChange;
      const select = ui['screen-change-policy'];
      const policyId = select.value;
      if (activity.busy || (review.preview.policyOptions && !policyId)) return;
      const openOutbox = event.submitter === ui['apply-and-open-development'];
      const instruction = ui['screen-change-instruction-field'].hidden ? undefined : ui['screen-change-instruction'].value.trim();
      select.disabled = ui['screen-change-open-policy'].disabled = true;
      withCreationFeedback(async () => {
        const result = await confirmScreenChange(review, instruction, policyId);
        screenChangeDialog.close();
        await review.afterSave(result);
        if (openOutbox) location.assign(projectUrl('/work#requests'));
      }, ui['screen-change-error'], event.submitter ?? ui['confirm-screen-change'], ui['cancel-screen-change']).then(() => {
        select.disabled = ui['screen-change-open-policy'].disabled = false;
        updateScreenChangePolicy();
      });
    });

    ui['delete-screen'].addEventListener('click', () => {
      if (!navigationState.frames.has(navigationState.selected)) return;
      void reviewCanvasChange('/api/delete-screen', { frameId: navigationState.selected }, ({ nextScreen }) => {
        const params = nextScreen ? '?' + new URLSearchParams({ screen: nextScreen }) : '';
        location.replace(projectUrl('/' + params));
      });
    });

    ui['open-deleted-screens'].addEventListener('click', () => {
      const entries = Object.entries(workspaceState.state.deletedScreens ?? {})
        .sort(([, left], [, right]) => (right.deletedAt ?? '').localeCompare(left.deletedAt ?? ''));
      const error = ui['restore-screen-error'];
      error.hidden = true;
      ui['deleted-screens-list'].after(error);
      const restorable = entries.filter(([, entry]) => entry.restorable).length;
      ui['deleted-screens-empty'].hidden = Boolean(entries.length);
      ui['deleted-screens-intro'].hidden = !entries.length;
      ui['deleted-screens-summary'].hidden = !entries.length;
      if (entries.length) deletedScreensDialog.setAttribute('aria-describedby', 'deleted-screens-intro');
      else deletedScreensDialog.removeAttribute('aria-describedby');
      ui['deleted-screens-summary'].textContent = restorable === entries.length
        ? entries.length + '개 · 최근 삭제 순'
        : entries.length + '개 중 ' + restorable + '개 복구 가능 · 최근 삭제 순';
      ui['deleted-screens-list'].replaceChildren(...entries.map(([frameId, entry]) => deletedScreenItem(frameId, entry)));
      deletedScreensDialog.showModal();
    });

    ui['close-deleted-screens'].addEventListener('click', () => { if (!activity.busy) deletedScreensDialog.close(); });

    deletedScreensDialog.addEventListener('cancel', event => { if (activity.busy) event.preventDefault(); });

    ui['create-canvas-screen'].addEventListener('submit', event => {
      event.preventDefault();
      const fields = event.currentTarget.elements;
      const input = { title: singleLine(fields.namedItem('title').value), summary: singleLine(fields.namedItem('summary').value),
        sections: Array.from(creationSections.children, section => ({
          title: singleLine(section.querySelector('[name="section-title"]').value),
          content: singleLine(section.querySelector('[name="section-content"]').value),
        })) };
      const policyDraftId = ui['screen-creation-policy'].value || undefined;
      void reviewCanvasChange('/api/create-screen', { screenId: screenRegistrationId, input, policyDraftId }, ({ receipt, policyDigest }) => {
        screenCreationDialog.close();
        openRegisteredScreen(receipt.id, policyDigest);
      }, ui['screen-creation-error']);
    });

    ui['create-screen-with-ai'].addEventListener('click', () => {
      const frameId = navigationState.selected;
      if (!frameId || !conversationState.ready || !workspaceState.screenAuthoring) return;
      withScreenCreationFeedback(async () => {
        const result = await request('/api/conversations', { frameId });
        workspaceState.state = result.state;
        screenCreationDialog.close();
        if (conversationsCommands.activateConversation(result.conversationId, true)) {
          ui.message.value = '프로젝트 디자인 시스템으로 새 화면을 만들어 주세요. ';
          ui.message.dispatchEvent(new Event('input', { bubbles: true }));
          ui.message.focus();
        }
      });
    });

    ui['start-project-policy'].addEventListener('click', startProjectPolicy);

    ui['new-canvas-policy'].addEventListener('click', () => {
      const picker = ui['new-policy-screen'];
      ui['choose-new-policy-screen'].reset();
      picker.replaceChildren(new Option('화면 없이 먼저 작성', ''), ...Array.from(navigationState.frames.values(), frame => new Option(frame.title, frame.id)));
      if (navigationState.frames.has(navigationState.selected)) picker.value = navigationState.selected;
      policyRegistrationId = 'draft-' + crypto.randomUUID().replaceAll('-', '');
      ui['policy-creation-error'].hidden = true;
      renderPolicyCreationChoice();
      policyCreationDialog.showModal();
    });

    ui['new-policy-screen'].addEventListener('change', renderPolicyCreationChoice);

    ui['close-new-canvas-policy'].addEventListener('click', () => { if (!activity.busy) policyCreationDialog.close(); });

    policyCreationDialog.addEventListener('cancel', event => { if (activity.busy) event.preventDefault(); });

    ui['choose-new-policy-screen'].addEventListener('submit', event => {
      event.preventDefault();
      const id = ui['new-policy-screen'].value;
      if (activity.busy) return;
      if (!id) {
        const input = policyCommands.policyInput(event.currentTarget);
        withCreationFeedback(async () => {
          const result = await request('/api/create-unlinked-policy', { policyDraftId: policyRegistrationId, input });
          workspaceState.state = result.state;
          policyCreationDialog.close();
          openUnlinkedPolicies(result.policyDraftId);
        }, ui['policy-creation-error'], ui['begin-new-canvas-policy'], ui['close-new-canvas-policy']);
        return;
      }
      if (!navigationState.frames.has(id)) return;
      policyCreationDialog.close();
      if (hasPolicyDraft(id)) {
        if (policyState.editingFrame === id) navigationCommands.openTab('policy');
        else location.assign(projectUrl('/?' + new URLSearchParams({ screen: id, panel: 'policy' })));
        return;
      }
      if (id !== navigationState.selected) {
        navigationCommands.select(id);
        boardAction('workspace:show-screen', { id });
      }
      if (policyState.editingFrame !== id) {
        policyCommands.fillPolicyEditor({});
        policyState.editingFrame = policyState.newPolicyFrame = id;
      }
      navigationCommands.openTab('policy');
      ui['policy-editor'].elements.namedItem('title').focus();
    });

    ui['open-unlinked-policies'].addEventListener('click', () => openUnlinkedPolicies());

    ui['close-unlinked-policies'].addEventListener('click', () => { if (!activity.busy) unlinkedPoliciesDialog.close(); });

    unlinkedPoliciesDialog.addEventListener('cancel', event => { if (activity.busy) event.preventDefault(); });

    ui['screen-from-unlinked-policy'].addEventListener('click', () => {
      unlinkedPoliciesDialog.close();
      openScreenCreation(ui['unlinked-policy-select'].value);
    });

    ui['view-unlinked-policy'].addEventListener('click', event => {
      const policy = workspaceState.state.unlinkedPolicyDrafts?.[ui['unlinked-policy-select'].value];
      if (policy) reviewCommands.openPolicyDocument(policy.title, policy.source, event.currentTarget);
    });

    ui['attach-unlinked-policy'].addEventListener('submit', event => {
      event.preventDefault();
      withCreationFeedback(async () => {
        const { frameId, digest } = await request('/api/attach-policy-draft', { frameId: ui['unlinked-policy-frame'].value,
          policyDraftId: ui['unlinked-policy-select'].value });
        unlinkedPoliciesDialog.close();
        openRegisteredScreen(frameId, digest);
      }, ui['unlinked-policy-error'], ui['attach-unlinked-policy-submit'], ui['close-unlinked-policies']);
    });

    ui['frame-start-policy'].addEventListener('click', startProjectPolicy);

    ui['frame-create-screen'].addEventListener('click', () => ui['new-canvas-screen'].click());
  }

  return {
    mount,
    renderChangeScope,
    renderCreationControls,
    reviewCanvasChange,
    singleLine,
  };
}
