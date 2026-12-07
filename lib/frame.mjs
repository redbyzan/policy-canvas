export const isolatedStorage = `<script>(() => {
  for (const name of ['localStorage', 'sessionStorage']) {
    const values = new Map();
    const storage = {
      get length() { return values.size; },
      getItem(key) { return values.get(String(key)) ?? null; },
      setItem(key, value) { values.set(String(key), String(value)); },
      removeItem(key) { values.delete(String(key)); },
      key(index) { return [...values.keys()][index] ?? null; },
      clear() { values.clear(); },
    };
    Object.defineProperty(window, name, { value: storage });
  }
})();</script>`;

export function frameScript(config) {
  const settings = JSON.stringify(config).replaceAll('<', '\\u003c');
  return `<script>(() => {
    const config = ${settings};
    let sent = false;
    let passed = false;
    let activeConversation;
    let observing = false;
    Object.defineProperty(window, 'unadChat', {
      configurable: true,
      set(bridge) {
        const send = bridge.send.bind(bridge);
        bridge.send = async (session, text, files) => {
          if (session !== 'prototype-chat-a' || text !== config.sample || files?.length) return send(session, text, files);
          const selected = document.querySelector('#history-title')?.textContent?.trim();
          const result = await send(session, text, files);
          if (result?.ok && selected) {
            activeConversation = selected;
            sent = true;
            check();
          }
          return result;
        };
        Object.defineProperty(window, 'unadChat', { configurable: true, writable: true, value: bridge });
      },
    });
    function check() {
      if (!sent || passed || !observing) return;
      if (document.querySelector('#history-title')?.textContent?.trim() !== activeConversation) return;
      const items = [...document.querySelectorAll('#history-messages article[data-role], #followups article[data-role]')];
      const message = items.at(-2)?.querySelector('.live-message-body')?.textContent.trim();
      const answer = items.at(-1)?.querySelector('.live-message-body')?.textContent.trim();
      const complete = document.querySelector('#policy-demo-complete');
      if (items.at(-2)?.dataset.role === 'user' && items.at(-1)?.dataset.role === 'assistant' &&
          message === config.sample && answer?.endsWith(config.expectedAnswer) && complete?.disabled) {
        passed = true;
        parent.postMessage({ type: 'policy-canvas:pass', token: config.token }, '*');
      }
    }
    addEventListener('DOMContentLoaded', () => {
      observing = true;
      new MutationObserver(check).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
      check();
    });
  })();</script>`;
}
export function composerEditFrame(rule, viewSpacing, comparison = false, preselected = false) {
  const config = JSON.stringify(rule).replaceAll('<', '\\u003c');
  return `<style>
    [data-policy-canvas-select] { outline: 2px solid var(--pc-region-accent); outline-offset: 3px; cursor: pointer; }
    [data-policy-canvas-compare] { outline: 1px solid var(--pc-region-accent); outline-offset: 2px; }
  </style><script>(() => {
    const config = ${config};
    const viewSpacing = ${JSON.stringify(viewSpacing ?? null)};
    const comparison = ${comparison};
    const baselineSize = config.baseline === 0 ? 0 : config.spacing[config.baseline];
    let composer;
    let selecting = false;
    let originalValue = '';
    const origin = new URL(location.href).origin;
    const notify = (type, fields = {}) => parent.postMessage({ type, ...fields }, origin);
    function choose() {
      selecting = false;
      composer.removeAttribute('data-policy-canvas-select');
      if (originalTabIndex === null) composer.removeAttribute('tabindex');
      else composer.setAttribute('tabindex', originalTabIndex);
      notify('policy-canvas:edit-selected', { component: config.component });
    }
    let originalTabIndex;
    addEventListener('DOMContentLoaded', () => requestAnimationFrame(() => {
      if (config.selector) {
        const elements = document.querySelectorAll(config.selector);
        composer = elements.length === 1 ? elements[0] : null;
      } else {
        composer = document.getElementById(config.domId);
        if (composer?.getAttribute('data-a2ui-component') !== config.component) composer = null;
      }
      const style = composer && getComputedStyle(composer);
      if (!style || !composer.getClientRects().length ||
          style.getPropertyValue(config.property) !== baselineSize + 'px' ||
          !Object.entries(config.spacing).every(([token, size]) => style.getPropertyValue(token).trim() === size + 'px')) {
        notify('policy-canvas:edit-unavailable');
        return;
      }
      originalValue = composer.style.getPropertyValue(config.property);
      const originalPriority = composer.style.getPropertyPriority(config.property);
      originalTabIndex = composer.getAttribute('tabindex');
      addEventListener('message', event => {
        if (selecting || event.source !== parent || event.origin !== origin ||
            event.data?.type !== 'policy-canvas:edit-spacing') return;
        const { spacing } = event.data;
        if (spacing === null) {
          if (originalValue) composer.style.setProperty(config.property, originalValue, originalPriority);
          else composer.style.removeProperty(config.property);
        } else if (typeof spacing === 'string' && Object.hasOwn(config.spacing, spacing)) {
          composer.style.setProperty(config.property, 'var(' + spacing + ')');
        } else return;
        if (comparison && getComputedStyle(composer).getPropertyValue(config.property) === (spacing === null ? baselineSize : config.spacing[spacing]) + 'px') {
          notify('policy-canvas:pm-compared', { version: spacing === null ? 'before' : 'after' });
        }
      });
      if (${preselected}) {
        composer.setAttribute('data-policy-canvas-area', '');
        notify('policy-canvas:edit-selected', { component: config.component });
        return;
      }
      if (viewSpacing || comparison) {
        if (viewSpacing) composer.style.setProperty(config.property, 'var(' + viewSpacing + ')');
        if (comparison) composer.setAttribute('data-policy-canvas-compare', '');
        notify('policy-canvas:edit-ready');
        return;
      }
      selecting = true;
      composer.setAttribute('data-policy-canvas-select', '');
      composer.setAttribute('tabindex', '0');
      document.addEventListener('click', event => {
        if (!selecting || !composer.contains(event.target)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        choose();
      }, true);
      composer.addEventListener('keydown', event => {
        if (!selecting || event.target !== composer || !['Enter', ' '].includes(event.key)) return;
        event.preventDefault();
        choose();
      });
      notify('policy-canvas:edit-ready');
    }), { once: true });
  })();</script>`;
}

export function pmReviewFrame(withoutReply) {
  return `<style>#policy-demo-next,#policy-demo-complete,#policy-demo-guide-open { display: none !important; }</style>
    <script>(() => {
      const withoutReply = ${withoutReply};
      const origin = new URL(location.href).origin;
      const report = step => parent.postMessage({ type: 'policy-canvas:pm-step', step }, origin);
      const session = () => localStorage.getItem('unad-chat-experiment.session');
      let sentRow;
      let sentSession;
      let missingTimer;
      addEventListener('DOMContentLoaded', () => {
        const followups = document.querySelector('#followups');
        const complete = document.querySelector('#policy-demo-complete');
        if (!followups || !complete) return report('unavailable');
        const observer = new MutationObserver(() => {
          if (!sentRow) {
            sentRow = followups.querySelector('article[data-role="user"]');
            if (!sentRow) return;
            sentSession = session();
            report('sent');
            if (!withoutReply) setTimeout(() => {
              if (sentSession === session() && sentRow.isConnected) complete.click();
            }, 1250);
            missingTimer = setTimeout(() => {
              observer.disconnect();
              report('missing');
            }, 4200);
            return;
          }
          const rows = [...document.querySelectorAll('#history-messages article[data-role], #followups article[data-role]')];
          const message = rows.at(-2);
          const answer = rows.at(-1);
          if (!sentSession || session() !== sentSession || message?.dataset.role !== 'user' ||
              message.querySelector('.live-message-body')?.textContent !== sentRow.querySelector('.live-message-body')?.textContent ||
              answer?.dataset.role !== 'assistant' || answer.classList.contains('is-waiting') ||
              !answer.querySelector('.live-message-body')?.textContent.trim() || !complete.disabled) return;
          observer.disconnect();
          clearTimeout(missingTimer);
          report('answered');
        });
        observer.observe(followups, { childList: true, subtree: true, attributes: true, characterData: true });
        const history = document.querySelector('#history-messages');
        if (history) observer.observe(history, { childList: true, subtree: true, attributes: true, characterData: true });
        report('ready');
      }, { once: true });
    })();</script>`;
}
