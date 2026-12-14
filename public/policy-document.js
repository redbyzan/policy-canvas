function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function table(rows, hasHeading) {
  const wrapper = element('div', '', 'policy-document-table');
  const grid = element('table');
  const body = element('tbody');
  rows.forEach((values, index) => {
    const heading = hasHeading && index === 0;
    const row = element('tr');
    row.append(...values.map(value => {
      const cell = element(heading ? 'th' : 'td', value);
      if (heading) cell.scope = 'col';
      return cell;
    }));
    if (heading) grid.createTHead().append(row);
    else body.append(row);
  });
  grid.append(body);
  wrapper.append(grid);
  return wrapper;
}

function appendSections(parent, sections, level) {
  for (const item of sections) {
    const section = element('section', '', 'policy-document-section');
    const title = item.kind === 'background' ? ['공통 조건', item.title].filter(Boolean).join(' · ') : item.title || '시나리오';
    section.append(element('h' + level, title, 'policy-document-heading'));
    if (item.description) section.append(element('p', item.description));
    if (item.kind === 'rule') appendSections(section, item.sections, Math.min(level + 1, 6));
    else {
      const steps = element('dl', '', 'policy-document-steps');
      for (const step of item.steps) {
        const row = element('div');
        const content = element('dd');
        content.append(element('p', step.text));
        if (step.note !== undefined) content.append(element('blockquote', step.note));
        if (step.table) content.append(table(step.table, false));
        row.append(element('dt', step.label), content);
        steps.append(row);
      }
      section.append(steps);
      for (const example of item.examples) {
        section.append(element('h' + Math.min(level + 1, 6), example.title || '예시', 'policy-document-examples'));
        if (example.description) section.append(element('p', example.description));
        section.append(table(example.rows, true));
      }
    }
    parent.append(section);
  }
}

export function renderPolicyStory(container, story) {
  const labels = [['actor', '사용자'], ['goal', '목표'], ['value', '사용자 가치']];
  container.replaceChildren(...(story ? labels.map(([key, label]) => {
    const row = element('div');
    row.append(element('dt', label), element('dd', story[key]));
    return row;
  }) : []));
}

export function renderPolicyDocument(container, policy, source, level = 3) {
  container.replaceChildren();
  if (policy && 'html' in policy) {
    const markdown = element('div', '', 'policy-document-markdown');
    // The API renders Markdown with raw HTML disabled and validates link destinations.
    markdown.innerHTML = policy.html;
    for (const block of markdown.querySelectorAll('[data-policy-gherkin]')) {
      const document = policy.gherkin[Number(block.dataset.policyGherkin)];
      renderPolicyDocument(block, document, '', Math.min(level + 1, 6));
    }
    container.append(markdown);
    return;
  }
  if (!policy?.sections.length) {
    if (source) container.append(element('p', source, 'policy-document-text'));
    return;
  }
  if (policy.description) container.append(element('p', policy.description, 'policy-document-description'));
  appendSections(container, policy.sections, level);
}
