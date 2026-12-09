import { AstBuilder, GherkinClassicTokenMatcher, Parser } from '@cucumber/gherkin';
import { IdGenerator } from '@cucumber/messages';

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

export function policyDocument(source) {
  if (typeof source !== 'string' || !source.trim()) return null;
  try {
    const parser = new Parser(new AstBuilder(IdGenerator.incrementing()), new GherkinClassicTokenMatcher());
    const { feature } = parser.parse(source);
    if (feature) return { title: feature.name, description: feature.description.trim(), sections: sections(feature.children) };
  } catch { /* Some linked policies contain free-form text. */ }
  return null;
}
