import { designEditRule, pixelTokens } from './composer-edit.mjs';
import { readRepoFile, reject } from './onboard-files.mjs';
import { hash } from './policy.mjs';

export const htmlScreenLimit = 2 * 2 ** 20;
export const htmlScreenTotalLimit = 48 * 2 ** 20;

export function htmlScreenFilename(id) {
  if (typeof id !== 'string' || !/^[a-z0-9-]{1,100}$/.test(id)) reject('HTML 화면 ID를 확인해 주세요.');
  return 'screen-' + id + '.html';
}

export function readHtmlScreen(root, file, id, sha256, regions = [], spacing = {}) {
  if (typeof file !== 'string' || !/\.html?$/i.test(file) || !Array.isArray(regions) || regions.length > 40 ||
      !spacing || typeof spacing !== 'object' || Array.isArray(spacing)) {
    reject(id + ': HTML 파일과 섹션 또는 디자인 토큰을 확인해 주세요.');
  }
  const bytes = readRepoFile(root, file, id + ' HTML', htmlScreenLimit);
  const html = bytes.toString('utf8');
  if (typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sha256) || hash(bytes) !== sha256 || !Buffer.from(html).equals(bytes) ||
      !/<head(?:\s[^>]*)?>/i.test(html) || !/<\/head\s*>/i.test(html)) {
    reject(id + ': UTF-8 HTML 문서와 SHA-256을 확인해 주세요.');
  }
  const tokens = pixelTokens([...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map(match => match[1]).join('\n'));
  const selectors = new Set();
  const components = new Set();
  const rules = regions.map(value => {
    const rule = designEditRule({ ...value, frameId: id });
    if (!rule?.selector?.startsWith('#') || selectors.has(rule.selector) || components.has(rule.component) ||
        !Object.entries(rule.spacing).every(([token, px]) => tokens.get(token) === px)) {
      reject(id + ': 고유한 섹션 선택자, 컴포넌트 ID와 HTML의 디자인 토큰을 확인해 주세요.');
    }
    selectors.add(rule.selector);
    components.add(rule.component);
    return rule;
  });
  const sectionSpacing = { ...Object.assign({}, ...rules.map(rule => rule.spacing)), ...spacing };
  const entries = Object.entries(sectionSpacing);
  if (entries.length < 2 || entries.length > 40 ||
      entries.some(([name, value]) => typeof value !== 'number' || value < 0 || value > 160 || tokens.get(name) !== value)) {
    reject(id + ': HTML에 정의된 편집용 간격 토큰을 확인해 주세요.');
  }
  return { html, sha256, regions: rules, spacing: sectionSpacing, bytes: bytes.length };
}
