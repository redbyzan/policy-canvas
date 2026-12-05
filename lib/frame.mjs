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
