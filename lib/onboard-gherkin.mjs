import { AstBuilder, GherkinClassicTokenMatcher, Parser } from '@cucumber/gherkin';
import { IdGenerator } from '@cucumber/messages';
import { reject } from './onboard-files.mjs';

function parse(text, label) {
  try {
    return new Parser(new AstBuilder(IdGenerator.incrementing()), new GherkinClassicTokenMatcher()).parse(text);
  } catch (error) {
    return reject(label + ' 파일의 Gherkin을 해석하지 못했습니다. (' + (error instanceof Error ? error.message : error) + ')');
  }
}

// Returns the policy record for an existing .feature or fenced .feature.md. The original bytes are
// kept verbatim: .feature.md is stored as-is, a bare .feature is wrapped in a fence around the same bytes.
export function policyFromFile(path, bytes) {
  const text = bytes.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(bytes)) reject(path + ' 파일은 UTF-8이어야 합니다.');
  let gherkin = text;
  let markdown;
  if (path.endsWith('.feature.md')) {
    const fences = [...text.matchAll(/^```(?:gherkin|feature)[^\S\n]*\n([\s\S]*?)^```[^\S\n]*$/gm)];
    if (fences.length === 0) {
      const title = /^# 기능:[ \t]*(\S[^\r\n]*)\r?$/m.exec(text)?.[1]?.trim();
      if (!title || !/^#{2,4}[ \t]+(?:시나리오(?: 개요)?[ \t]*:|인수조건[ \t]*\r?$)/m.test(text)) {
        reject(path + ': 기능 제목과 시나리오 또는 인수조건이 필요합니다.');
      }
      return { title, markdown: text };
    }
    if (fences.length !== 1) reject(path + ': gherkin 코드 블록이 정확히 하나여야 합니다.');
    gherkin = fences[0][1];
    markdown = text;
  } else if (path.endsWith('.feature')) {
    markdown = '```gherkin\n' + text + (text.endsWith('\n') ? '' : '\n') + '```\n';
  } else {
    reject(path + ': .feature 또는 .feature.md 파일이어야 합니다.');
  }
  const feature = parse(gherkin, path).feature;
  const scenarios = (feature?.children ?? []).flatMap(child =>
    child.scenario ? [child.scenario] : (child.rule?.children ?? []).flatMap(nested => nested.scenario ? [nested.scenario] : []));
  if (!feature?.name?.trim() || !scenarios.length) reject(path + ': 기능 이름과 시나리오가 필요합니다.');
  return { title: feature.name.trim(), markdown };
}
