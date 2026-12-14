import { developmentBriefText } from './development-request-message.mjs';
import { attachmentBytes } from './attachment-rules.mjs';

function fileData(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(new Error('선택한 파일을 읽을 수 없습니다.'));
    reader.readAsDataURL(file);
  });
}

export function mountDevelopmentInbox({ ui, request, projectUrl, statuses }) {
  const dialog = ui['development-inbox'];
  const select = ui['development-inbox-select'];
  const status = ui['development-inbox-status'];
  const detail = ui['development-inbox-detail'];
  const attachments = ui['development-inbox-files'];
  const form = ui['development-evidence-form'];
  const pathInput = ui['development-evidence-path'];
  const fileInput = ui['development-evidence-file'];
  const feedback = ui['development-evidence-status'];
  let opened;
  let loading;

  function renderFiles(requestId, files) {
    ui['development-inbox-empty'].hidden = files.length > 0;
    attachments.replaceChildren(...files.map(file => {
      const item = document.createElement('li');
      const link = document.createElement('a');
      link.href = projectUrl('/development-evidence?' + new URLSearchParams({ request: requestId, file: file.id }));
      link.textContent = file.name;
      link.target = '_blank';
      link.rel = 'noopener';
      item.append(link);
      if (file.mime.startsWith('image/')) {
        const image = document.createElement('img');
        image.alt = file.name;
        image.src = link.href;
        image.loading = 'lazy';
        item.append(image);
      }
      return item;
    }));
  }

  async function load(requestId) {
    const token = loading = {};
    opened = undefined;
    detail.hidden = true;
    status.textContent = '개발 요청을 불러오고 있습니다.';
    try {
      const data = await request('/api/development-requests?' + new URLSearchParams({ id: requestId }));
      if (loading !== token || !dialog.open) return;
      const { brief, request: entry } = data;
      opened = { id: entry.id, version: data.version };
      ui['development-inbox-request-info'].textContent = statuses[entry.status] ?? entry.status;
      const instruction = ui['development-inbox-instruction'];
      instruction.textContent = brief.change?.instruction ?? '';
      instruction.hidden = !instruction.textContent;
      const source = ui['development-inbox-source'];
      source.open = false;
      source.hidden = !brief.gherkin && !brief.change?.description;
      ui['development-inbox-description'].textContent = brief.batch ? developmentBriefText(brief) : brief.gherkin || brief.change?.description || '';
      form.reset();
      feedback.textContent = '';
      renderFiles(entry.id, entry.evidence ?? []);
      status.textContent = '';
      detail.hidden = false;
    } catch (error) {
      if (loading === token && dialog.open) status.textContent = error.message;
    }
  }

  async function open(requestId) {
    if (!dialog.open) dialog.showModal();
    const token = loading = {};
    opened = undefined;
    detail.hidden = true;
    ui['development-inbox-select-field'].hidden = true;
    status.textContent = '수신함을 불러오고 있습니다.';
    try {
      const { requests } = await request('/api/development-requests');
      if (loading !== token || !dialog.open) return;
      select.replaceChildren(...requests.map(entry => new Option(entry.title, entry.id)));
      if (!requests.length) {
        status.textContent = '받은 개발 요청이 없습니다.';
        return;
      }
      ui['development-inbox-select-field'].hidden = false;
      if (requestId && !requests.some(entry => entry.id === requestId)) {
        select.selectedIndex = -1;
        status.textContent = '이 프로젝트의 수신함에서 개발 요청을 찾지 못했습니다.';
        return;
      }
      select.value = requestId ?? requests[0].id;
      await load(select.value);
    } catch (error) {
      if (loading === token && dialog.open) status.textContent = error.message;
    }
  }

  ui['open-development-inbox'].addEventListener('click', () => void open());
  ui['close-development-inbox'].addEventListener('click', () => dialog.close());
  select.addEventListener('change', () => void load(select.value));
  dialog.addEventListener('close', () => {
    loading = opened = undefined;
    ui['project-menu-toggle'].focus({ preventScroll: true });
  });

  pathInput.addEventListener('input', () => {
    if (pathInput.value.trim()) fileInput.value = '';
  });
  fileInput.addEventListener('change', () => {
    if (fileInput.files.length) pathInput.value = '';
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const target = opened;
    if (!target) return;
    const path = pathInput.value.trim();
    const [file] = fileInput.files;
    if (!path && !file) {
      feedback.textContent = '파일 경로를 입력하거나 파일을 선택해 주세요.';
      return;
    }
    if (file && file.size > attachmentBytes) {
      feedback.textContent = '8MB 이하의 파일을 선택해 주세요.';
      return;
    }
    const submit = ui['development-evidence-submit'];
    submit.disabled = true;
    feedback.textContent = '검수 자료를 첨부하고 있습니다.';
    try {
      const input = file ? { file: { name: file.name, data: await fileData(file) } } : { path };
      const data = await request('/api/development-evidence', { requestId: target.id, version: target.version, ...input });
      if (opened !== target) return;
      renderFiles(target.id, data.evidence);
      form.reset();
      feedback.textContent = '검수 자료를 첨부했습니다.';
    } catch (error) {
      if (opened === target) feedback.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });
  return open;
}
