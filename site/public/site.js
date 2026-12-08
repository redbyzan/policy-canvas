const stages = document.querySelector('[data-stages]');
const tabs = [...stages.querySelectorAll('button')];
const panels = tabs.map(tab => document.getElementById(tab.getAttribute('aria-controls')));

function selectStage(current) {
  tabs.forEach((tab, index) => {
    const selected = index === current;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    panels[index].hidden = !selected;
  });
}

stages.setAttribute('role', 'tablist');
stages.setAttribute('aria-orientation', 'vertical');
tabs.forEach((tab, index) => {
  tab.setAttribute('role', 'tab');
  panels[index].setAttribute('role', 'tabpanel');
  panels[index].setAttribute('aria-labelledby', tab.id);
  panels[index].tabIndex = 0;
  tab.addEventListener('click', () => selectStage(index));
});
stages.addEventListener('keydown', event => {
  const current = tabs.indexOf(event.target);
  if (current === -1) return;
  let next;
  switch (event.key) {
    case 'ArrowDown': next = (current + 1) % tabs.length; break;
    case 'ArrowUp': next = (current + tabs.length - 1) % tabs.length; break;
    case 'Home': next = 0; break;
    case 'End': next = tabs.length - 1; break;
    default: return;
  }
  event.preventDefault();
  selectStage(next);
  tabs[next].focus();
});
selectStage(0);
stages.hidden = false;

const copy = document.querySelector('[data-copy]');
const status = document.querySelector('[data-copy-status]');
const commands = document.getElementById('install-code');
let resetCopy;
copy.hidden = !navigator.clipboard;
copy.addEventListener('click', async () => {
  clearTimeout(resetCopy);
  try {
    await navigator.clipboard.writeText(commands.textContent);
    copy.textContent = copy.dataset.success;
    status.textContent = copy.dataset.success;
  } catch {
    const range = document.createRange();
    range.selectNodeContents(commands);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    status.textContent = copy.dataset.failure;
  }
  resetCopy = setTimeout(() => {
    copy.textContent = copy.dataset.label;
    status.textContent = '';
  }, 2500);
});
