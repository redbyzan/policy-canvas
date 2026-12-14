interface PolicyStep { label: string; text: string; table?: string[][]; note?: string }
interface PolicyExample { title: string; description: string; rows: string[][] }
interface PolicyScenario {
  kind: 'scenario' | 'background'; title: string; description: string; steps: PolicyStep[]; examples: PolicyExample[];
}
interface PolicyRule { kind: 'rule'; title: string; description: string; sections: PolicySection[] }
type PolicySection = PolicyScenario | PolicyRule;
export interface PolicyDocument { title: string; description: string; sections: PolicySection[] }
export interface PolicyMarkdown { html: string; gherkin: PolicyDocument[] }
export function policyDocument(source: unknown): PolicyDocument | null;
export function policyReadingView(source: unknown): PolicyDocument | PolicyMarkdown | null;
