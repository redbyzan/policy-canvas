import { AstBuilder, GherkinClassicTokenMatcher, Parser, dialects } from '@cucumber/gherkin';
import { IdGenerator } from '@cucumber/messages';
import MarkdownIt from 'markdown-it';

const labels = { Context: '조건', Action: '만일', Outcome: '그러면', Conjunction: '그리고', Unknown: '단계' };
const tableRows = rows => rows.map(row => row.cells.map(cell => cell.value));

function sections(children) {
  return children.flatMap(({ rule, background, scenario }) => {
    if (rule) return [{ kind: 'rule', title: rule.name, description: rule.description.trim(), sections: sections(rule.children) }];
    const item = scenario ?? background;
    if (!item) return [];
    return [{
      kind: scenario ? 'scenario' : 'background',
      title: item.name,
      description: item.description.trim(),
      steps: item.steps.map(step => ({
        label: /^(?:But|하지만|단)$/i.test(step.keyword.trim()) ? '하지만' : labels[step.keywordType] ?? labels.Unknown,
        text: step.text,
        ...(step.dataTable && { table: tableRows(step.dataTable.rows) }),
        ...(step.docString && { note: step.docString.content }),
      })),
      examples: (scenario?.examples ?? []).flatMap(example => example.tableHeader ? [{
        title: example.name, description: example.description.trim(),
        rows: tableRows([example.tableHeader, ...example.tableBody]),
      }] : []),
    }];
  });
}

function parseFeature(source) {
  if (typeof source !== 'string' || !source.trim()) return null;
  try {
    const parser = new Parser(new AstBuilder(IdGenerator.incrementing()), new GherkinClassicTokenMatcher());
    return parser.parse(source).feature ?? null;
  } catch { /* Some linked policies contain free-form text. */ }
  return null;
}

export function policyDocument(source) {
  const feature = parseFeature(source);
  return feature && { title: feature.name, description: feature.description.trim(), sections: sections(feature.children) };
}

// Every Scenario/Scenario Outline declaration in the Feature and its Rules, with the lines Cucumber reports for its cases.
export function policyDeclarations(source) {
  const feature = parseFeature(source);
  if (!feature) return null;
  const outlineKeywords = dialects[feature.language]?.scenarioOutline ?? [];
  return feature.children.flatMap(({ rule, scenario }) => rule ? rule.children.flatMap(child => child.scenario ?? []) : scenario ?? [])
    .map(item => ({ title: item.name, line: item.location.line,
      requiresExamples: item.examples.length > 0 || outlineKeywords.includes(item.keyword),
      rows: item.examples.flatMap(example => example.tableBody.map(row => row.location.line)) }));
}

const markdown = new MarkdownIt({ html: false });
markdown.validateLink = url => /^(?:https?:\/\/|mailto:)/i.test(url);
markdown.renderer.rules.link_open = (tokens, index, options, _env, renderer) => {
  tokens[index].attrSet('target', '_blank');
  tokens[index].attrSet('rel', 'noopener noreferrer');
  return renderer.renderToken(tokens, index, options);
};
markdown.renderer.rules.image = (tokens, index, options, env, renderer) =>
  markdown.utils.escapeHtml(renderer.renderInlineAsText(tokens[index].children, options, env));

const renderFence = markdown.renderer.rules.fence;

function fencedPolicy(token) {
  if (token.type !== 'fence' || !/^(?:gherkin|feature)$/i.test(token.info.trim())) return null;
  const document = policyDocument(token.content);
  return document?.sections.length ? document : null;
}

markdown.renderer.rules.fence = (tokens, index, options, env, renderer) => {
  const document = fencedPolicy(tokens[index]);
  if (!document) return renderFence(tokens, index, options, env, renderer);
  const position = env.gherkin.push(document) - 1;
  return '<div class="policy-document-embedded" data-policy-gherkin="' + position + '"></div>\n';
};
markdown.renderer.rules.table_open = () => '<div class="policy-document-table"><table>';
markdown.renderer.rules.table_close = () => '</table></div>\n';
function renderCell(tokens, index, options, _env, renderer) {
  const token = tokens[index];
  const alignment = token.attrGet('style')?.match(/^text-align:(left|center|right)$/)?.[1];
  if (alignment) token.attrs = [['class', 'policy-document-align-' + alignment]];
  return renderer.renderToken(tokens, index, options);
}
markdown.renderer.rules.th_open = markdown.renderer.rules.td_open = renderCell;

export function policyReadingView(source) {
  const document = policyDocument(source);
  if (document?.sections.length) return document;
  if (typeof source !== 'string' || !source.trim()) return null;

  const env = { gherkin: [] };
  const tokens = markdown.parse(source, env);
  if (tokens.length === 1) {
    const fenced = fencedPolicy(tokens[0]);
    if (fenced) return fenced;
  }

  // The dialog title is h2. Keep the Markdown hierarchy beneath it.
  const headings = tokens.filter(token => token.type === 'heading_open' || token.type === 'heading_close');
  const firstLevel = headings.reduce((level, token) => Math.min(level, Number(token.tag.slice(1))), 6);
  for (const token of headings) {
    token.tag = 'h' + Math.min(6, 3 + Number(token.tag.slice(1)) - firstLevel);
  }
  return { html: markdown.renderer.render(tokens, markdown.options, env), gherkin: env.gherkin };
}
