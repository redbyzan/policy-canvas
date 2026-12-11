import { createHash, randomBytes } from 'node:crypto';
import { hash } from './policy.mjs';
import { AstBuilder, GherkinClassicTokenMatcher, Parser } from '@cucumber/gherkin';
import { IdGenerator } from '@cucumber/messages';
import { policySource, registeredContext } from './policy-implementation.mjs';

export const contextLimits = { cards: 40, reads: 6, readBytes: 6000, totalBytes: 24_000 };
const secretLine = /(api[_-]?key|secret|token|password|passwd|authorization|bearer|credential|private[_-]?key)(["']?\s*[:=]\s*|\s+)["']?[^\s"',;]{4,}/gi;
const secretValue = /\b(?:sk|pk|ghp|gho|xox[abp])[-_][A-Za-z0-9_-]{12,}|\b[A-Za-z0-9+/_-]{40,}={0,2}(?![A-Za-z0-9])/g;

// Source excerpts are model-visible, so anything credential-shaped is hidden before it leaves the server.
export function maskSecrets(text) {
  return String(text).replace(secretLine, (_, name) => name + ': [가림]').replace(secretValue, '[가림]');
}

const clip = (text, limit) => {
  const bytes = Buffer.from(text, 'utf8');
  if (bytes.length <= limit) return text;
  const suffix = '\n…(잘림)';
  const suffixBytes = Buffer.byteLength(suffix);
  return limit < suffixBytes ? '' : bytes.subarray(0, limit - suffixBytes).toString('utf8').replace(/�$/, '') + suffix;
};

export const screenshotLimit = 1024 * 1024;
// Why the model asks to see the page. Only these two are accepted; the URL is never part of a request.
export const visualReasons = ['visual_appearance', 'text_missing_or_insufficient'];

// The exact JPEG handed to the model, copied from the MCP image. Anything that is not a bounded JPEG is not evidence.
function screenshotOf(image) {
  if (image?.mimeType !== 'image/jpeg' || typeof image.data !== 'string' || image.data.length > Math.ceil(screenshotLimit / 3) * 4) return;
  const bytes = Buffer.from(image.data, 'base64');
  if (!bytes.length || bytes.length > screenshotLimit || bytes[0] !== 0xff || bytes[1] !== 0xd8 ||
      bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) return;
  return { bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
}
function observationUrl(value) {
  if (typeof value !== 'string' || Buffer.byteLength(value) > 512) return;
  const url = URL.parse(value);
  if (url && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash) return value;
}

const captureOf = capture => {
  const width = capture?.viewport?.width, height = capture?.viewport?.height;
  const url = observationUrl(capture?.url);
  const time = new Date(capture?.capturedAt);
  if (!url || !Number.isInteger(width) || !Number.isInteger(height) || Number.isNaN(time.getTime())) return;
  return { url, capturedAt: time.toISOString(), viewport: { width, height } };
};

// Server-side facts about the text observation of a web card. Nothing here is supplied by the model.
const webOf = web => {
  const url = observationUrl(web?.url);
  const time = new Date(web?.observedAt);
  if (!url || Number.isNaN(time.getTime())) return;
  return { url, observedAt: time.toISOString() };
};

const stale = '자료가 바뀌었습니다. 이 요청에서는 읽을 수 없으니 다시 요청해 주세요.';

// One scope belongs to one dialogue request. Cards carry metadata only; text is loaded on read, revalidated
// against the version indexed for the model, and every successful read is recorded in a server-side ledger.
// `valid` is checked right before evidence is handed out, so a cancelled or replaced request records nothing.
export function createContextScope(cards) {
  const entries = new Map(cards.slice(0, contextLimits.cards).map(card => [randomBytes(9).toString('hex'), card]));
  const ids = new Map([...entries].map(([id, card]) => [card, id]));
  const visualId = [...entries].find(([, card]) => card.kind === 'web' && typeof card.capture === 'function')?.[0];
  const ledger = new Map();
  // Screenshot bytes never travel inside citation objects; the server fetches them here by citation identity.
  const shots = new WeakMap();
  const pending = new Set();
  let total = 0;
  let captureUsed = false;
  let closed = false;
  return {
    size: entries.size,
    // True only when a card can be observed visually; the screenshot tool is advertised for these scopes only.
    visual: visualId !== undefined,
    index: () => [...entries].map(([id, card]) => ({ id, kind: card.kind, label: card.label,
      version: card.version.slice(0, 12), ...(card.summary && { summary: card.summary }),
      ...(card.parent && ids.has(card.parent) && { parent: ids.get(card.parent) }), ...(card.base && { selectedBase: true }),
      ...(id === visualId && { screenshotEligible: true }) })),
    async read(id, valid = () => true) {
      const card = typeof id === 'string' ? entries.get(id) : undefined;
      if (!card) return { error: '이 대화에서 허용된 자료가 아닙니다. 목록의 id만 사용해 주세요.' };
      if (closed || !valid()) return { error: '이 요청은 더 이상 유효하지 않습니다.' };
      if (!ledger.has(id) && !pending.has(id) && ledger.size + pending.size >= contextLimits.reads) {
        return { error: '한 번에 읽을 수 있는 자료 수를 넘었습니다.' };
      }
      if (total >= contextLimits.totalBytes) return { error: '이번 요청에서 읽을 수 있는 분량을 넘었습니다.' };
      const reserved = !ledger.has(id) && !pending.has(id);
      if (reserved) pending.add(id);
      try {
        const current = await card.read();
        if (closed || !valid()) return { error: '이 요청은 더 이상 유효하지 않습니다.' };
        if (current && 'error' in current) return current;
        if (!current || current.version !== card.version) return { error: stale };
        // No await between the budget check and the update: concurrent reads cannot overshoot the total.
        const room = contextLimits.totalBytes - total;
        if (room <= 0) return { error: '이번 요청에서 읽을 수 있는 분량을 넘었습니다.' };
        // Policy wording is the source of truth for a revision. Mask repository excerpts and web text only.
        const web = card.kind === 'web' ? webOf(current.web) : undefined;
        if (card.kind === 'web' && (!web || typeof current.text !== 'string')) return { error: '웹 화면 정보를 확인하지 못했습니다.' };
        const masked = card.kind === 'code' || card.kind === 'test' || web ? maskSecrets(current.text) : current.text;
        const content = web && !masked.trim() ? '' : masked;
        const limit = Math.min(contextLimits.readBytes, room);
        const text = clip(content, limit);
        // A web page with no readable body is a real result for the model, not a budget failure.
        if (!text && !(web && !content.trim())) return { error: '이번 요청에서 읽을 수 있는 분량을 넘었습니다.' };
        const truncated = text !== content;
        total += Buffer.byteLength(text);
        const result = { id, label: card.label, version: card.version.slice(0, 12), text, ...(truncated && { truncated }) };
        const record = { kind: card.kind, label: card.label, version: card.version, card, truncated };
        if (web) {
          // One ledger string feeds both the MCP reply and the stored excerpt.
          const truncation = text !== content ? (room < contextLimits.readBytes ? 'batch_total' : 'per_source') : current.clipped ? 'per_source' : 'none';
          const status = text ? 'text' : 'empty';
          const observed = { url: web.url, observedAt: web.observedAt, status, deliveredBytes: Buffer.byteLength(text), truncation };
          record.web = { ...observed, ...(text && { excerpt: text }) };
          result.web = { finalUrl: web.url, observedAt: web.observedAt, bodyStatus: status, deliveredBytes: observed.deliveredBytes,
            truncation, screenshotEligible: id === visualId };
        }
        ledger.set(id, record);
        return result;
      } finally {
        if (reserved) pending.delete(id);
      }
    },
    // Citations come only from the ledger and are revalidated against the live source; invented, unread
    // or since-changed ids are dropped.
    async citations(requested) {
      const wanted = [...new Set(Array.isArray(requested) ? requested : [])].filter(id => ledger.has(id)).slice(0, 8);
      const checked = await Promise.all(wanted.map(async id => {
        const item = ledger.get(id);
        const current = await item.card.read().catch(() => undefined);
        if (current?.version !== item.version) return;
        const citation = { kind: item.kind, label: item.label, version: item.version.slice(0, 12) };
        if (item.web) citation.web = { ...item.web };
        if (item.screenshot) {
          citation.preview = { sha256: item.screenshot.sha256, bytes: item.screenshot.bytes.length, ...item.capture,
            viewport: { ...item.capture.viewport } };
          shots.set(citation, item.screenshot.bytes);
        }
        return citation;
      }));
      return checked.filter(Boolean);
    },
    screenshot: citation => shots.get(citation),
    // Optional visual observation of a web card whose text was read. Exactly one valid attempt per scope, whatever its outcome.
    async capture(id, reason, valid = () => true) {
      const card = typeof id === 'string' ? entries.get(id) : undefined;
      if (!card || id !== visualId) return { error: '이 대화에서 스크린샷을 만들 수 있는 웹 화면이 아닙니다.' };
      if (!visualReasons.includes(reason)) return { error: '스크린샷 사유는 ' + visualReasons.join(', ') + ' 중 하나여야 합니다.' };
      const item = ledger.get(id);
      if (!item?.web) return { error: '먼저 policy_context_read로 이 웹 화면의 텍스트를 성공적으로 읽어야 합니다.' };
      if (closed || !valid()) return { error: '이 요청은 더 이상 유효하지 않습니다.' };
      if (captureUsed) return { error: '이 요청에서는 스크린샷을 이미 한 번 요청했습니다.' };
      captureUsed = true; // consumed before any await, whatever happens next
      const shot = await card.capture();
      if (closed || !valid()) return { error: '이 요청은 더 이상 유효하지 않습니다.' };
      const image = shot?.status === 'captured' ? screenshotOf(shot.image) : undefined;
      const capture = image && captureOf(shot.capture);
      if (!image || !capture || capture.url !== item.web.url) {
        return { id, status: shot?.status === 'captured' ? 'failed' : shot?.status ?? 'failed',
          error: shot?.message ?? '스크린샷을 만들지 못했습니다. 읽은 텍스트만 근거로 사용하세요.' };
      }
      item.screenshot = image;
      item.capture = capture;
      return { id, status: 'captured', url: capture.url, capturedAt: capture.capturedAt, viewport: capture.viewport,
        note: '텍스트를 읽은 뒤 같은 페이지에서 촬영한 이미지이며 네트워크는 닫혀 있어 늦게 로드되는 요소가 빠질 수 있습니다.',
        image: shot.image };
    },
    // Ends every card's external resources. The ledger stays readable for citations.
    close() {
      if (closed) return;
      closed = true;
      for (const card of entries.values()) card.close?.();
    },
    baseRead: () => [...ledger.values()].some(item => item.card.base && !item.truncated),
  };
}

// Approved raw scenario spans by Cucumber AST location (tags through the line before the next sibling).
function scenarioSpans(gherkin) {
  try {
    const feature = new Parser(new AstBuilder(IdGenerator.uuid()), new GherkinClassicTokenMatcher()).parse(gherkin).feature;
    if (!feature) return [];
    const lines = gherkin.split(/\r?\n/);
    const marks = [];
    const start = node => Math.min(node.location.line, ...(node.tags ?? []).map(tag => tag.location.line));
    for (const child of feature.children) {
      if (child.rule) {
        marks.push({ line: start(child.rule) });
        for (const inner of child.rule.children) {
          marks.push({ line: start(inner.scenario ?? inner.background), scenario: inner.scenario, background: inner.background, rule: child.rule });
        }
      } else marks.push({ line: start(child.scenario ?? child.background), scenario: child.scenario, background: child.background });
    }
    const excerpt = index => lines.slice(marks[index].line - 1, (marks[index + 1]?.line ?? lines.length + 1) - 1)
      .join('\n').trimEnd();
    const backgrounds = marks.flatMap((mark, index) => mark.background ? [{ rule: mark.rule, text: excerpt(index) }] : []);
    return marks.flatMap((mark, index) => {
      if (!mark.scenario) return [];
      const context = backgrounds.filter(item => !item.rule || item.rule === mark.rule).map(item => item.text);
      return [{ name: mark.scenario.name, rule: mark.rule?.name, line: mark.line, text: [...context, excerpt(index)].join('\n\n') }];
    });
  } catch {
    return [];
  }
}

const uniqueSpans = gherkin => {
  const spans = scenarioSpans(gherkin);
  return spans.filter(span => spans.filter(other => other.name === span.name).length === 1);
};
const around = (text, needle, count = 60) => {
  const lines = text.split(/\r?\n/);
  const first = lines.findIndex(line => line.includes(needle));
  return first < 0 ? '등록된 테스트 이름과 일치하는 코드 구간을 찾지 못했습니다.' : lines.slice(first, first + count).join('\n');
};

// Individual anchors: the approved policy, each scenario, and (only for registry links bound to this exact
// policy digest) registered test and code anchors. Every card re-derives itself from the live source on read.
export async function contextCards(sources, root, project) {
  const prioritizedPolicies = [];
  const cards = [];
  for (const source of sources) {
    const now = source.current();
    if (!now) continue;
    const policy = { kind: 'policy', label: source.title, version: now.version, base: source.base,
      summary: source.status === 'approved' ? '승인 정책' : '등록 정책', read: async () => source.current() };
    (source.prioritizePolicy ? prioritizedPolicies : cards).push(policy);
    if (source.status === 'draft') continue;
    const live = () => {
      const latest = source.current();
      return latest && { latest, gherkin: policySource(latest.text) };
    };
    const spans = uniqueSpans(policySource(now.text));
    const scenarioCards = new Map();
    for (const span of spans) {
      const version = (latest, found) => hash(JSON.stringify(['scenario', latest.version, span.name, found.text]));
      const card = { kind: 'scenario', label: span.name + ' · 시나리오', version: version(now, span), base: source.base, parent: policy,
        summary: '정책: ' + source.title + (span.rule ? ' · 규칙: ' + span.rule : '') + ' · ' + span.line + '행부터',
        read: async () => {
          const current = live();
          const found = current && uniqueSpans(current.gherkin).find(item => item.name === span.name);
          return found ? { version: version(current.latest, found), text: found.text } : undefined;
        } };
      scenarioCards.set(span.name, card);
      cards.push(card);
    }
    const links = registeredContext(root, project, now.text).filter(item => scenarioCards.has(item.scenario));
    const seen = new Set();
    const relink = (item, pick) => async () => {
      const current = live();
      const match = current && registeredContext(root, project, current.latest.text)
        .filter(link => link.scenario === item.scenario).map(link => pick(link, current.latest)).find(Boolean);
      return match;
    };
    for (const link of links) {
      const parent = scenarioCards.get(link.scenario);
      const note = '시나리오: ' + link.scenario + ' · 정책: ' + source.title + ' · 연결: ' + link.status;
      const testStatus = { passed: '현재 버전 통과', failed: '현재 버전 실패', registered: '현재 버전 실행 기록 없음',
        unverified: '연결 파일 확인 필요' };
      for (const check of link.checks) {
        const make = (item, latest, status) => ({
          version: hash(JSON.stringify(['test', latest.version, link.scenario, check.path, check.test, item.sha256, status])),
          text: '테스트: ' + item.path + ' · ' + item.test + '\n검증: ' + testStatus[status] + '\n' + around(item.text, item.test),
        });
        const first = make(check, now, link.status);
        if (seen.has(first.version)) continue;
        seen.add(first.version);
        cards.push({ kind: 'test', label: check.path + ' · ' + check.test, version: first.version, parent,
          summary: note,
          read: relink(link, (fresh, latest) => {
            const item = fresh.checks.find(other => other.path === check.path && other.test === check.test);
            return item && make(item, latest, fresh.status);
          }) });
      }
      for (const ref of link.implementation) {
        const make = (item, latest) => ({ version: hash(JSON.stringify(['code', latest.version, link.scenario, item.path, item.line, item.sha256])),
          text: item.path + ':' + item.line + (item.description ? ' — ' + item.description : '') + '\n' + item.excerpt });
        const first = make(ref, now);
        if (seen.has(first.version)) continue;
        seen.add(first.version);
        cards.push({ kind: 'code', label: ref.path + ':' + ref.line, version: first.version, parent,
          summary: note,
          read: relink(link, (fresh, latest) => {
            const item = fresh.implementation.find(other => other.path === ref.path && other.line === ref.line);
            return item && make(item, latest);
          }) });
      }
    }
  }
  return [...prioritizedPolicies, ...cards];
}
