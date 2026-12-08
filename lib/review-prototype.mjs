// Developer-registered review prototypes. Shared by the server (project.json
// validation) and the browser (re-validation before an anchor is given an href),
// so both sides apply exactly the same rules.
const loopbackHosts = new Set(['127.0.0.1', 'localhost', '[::1]']);
const maxEntries = 500;

// Returns the normalized URL for a plain-HTTP loopback origin with an explicit
// port, or null. Credentials, fragments, whitespace, backslashes and any other
// host are refused.
export function reviewPrototypeUrl(value) {
  if (typeof value !== 'string' || value.length > 2048 || /[\s\\#\u0000-\u001f\u007f]/.test(value)) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'http:' || !loopbackHosts.has(url.hostname) || url.username || url.password || url.hash) return null;
  if (!/^[1-9]\d{0,4}$/.test(url.port) || Number(url.port) > 65535) return null;
  return url.href;
}

// Keeps only entries that are well-formed and point to a known frame. Invalid
// entries are dropped one by one; this never throws. Whether an entry matches
// the frame's *current* Gherkin digest is decided later, per request.
export function reviewPrototypeEntries(value, frameIds) {
  if (!Array.isArray(value)) return [];
  const ids = new Set();
  const frames = new Set();
  const entries = [];
  for (const item of value.slice(0, maxEntries)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const { frameId, digest, label, url } = item;
    const id = item.id ?? frameId;
    const cleanUrl = reviewPrototypeUrl(url);
    if (typeof frameId !== 'string' || !frameIds.has(frameId) || frames.has(frameId) ||
        typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id) || ids.has(id) ||
        typeof digest !== 'string' || !/^[0-9a-f]{64}$/.test(digest) ||
        typeof label !== 'string' || !label.trim() || label.trim().length > 80 || /[\u0000-\u001f\u007f]/.test(label) ||
        !cleanUrl) continue;
    ids.add(id);
    frames.add(frameId);
    entries.push({ id, frameId, digest, label: label.trim(), url: cleanUrl });
  }
  return entries;
}
