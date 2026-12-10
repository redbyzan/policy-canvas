import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contract, documentDraftFrom, documentInteraction, draftFrom } from '../lib/policy.mjs';
import { policyDocument, policyReadingView } from '../lib/policy-document.mjs';

const project = { commit: 'a'.repeat(40), artifact: 'b'.repeat(64), contract };
const proposal = { ...contract, title: '일반 챗봇의 응답 기록', scenario: '질문과 답변을 같은 대화에 남긴다', sampleMessage: '주간 문의를 정리해 주세요.' };

test('승인 원문은 Gherkin 검수 동작과 기준 제품을 연결한다', () => {
  const draft = draftFrom(proposal, project);
  assert.match(draft.source, /# language: ko/);
  assert.ok(draft.source.includes(proposal.sampleMessage));
  assert.equal(draft.manifest.commit, project.commit);
  assert.notEqual(draft.digest, draftFrom({ ...proposal, sampleMessage: '다른 검수 문장' }, project).digest);
  assert.notEqual(draft.digest, draftFrom(proposal, { ...project, artifact: 'c'.repeat(64) }).digest);
});

test('정책에 없는 토큰과 개행 삽입, 모호한 표현을 거부한다', () => {
  for (const invalid of [
    { ...proposal, token: '--unregistered' },
    { ...proposal, title: '첫 줄\n시나리오: 무단 추가' },
    { ...proposal, title: '답변을 확인할 수 있다' },
  ]) assert.throws(() => draftFrom(invalid, project));
});

test('같은 정책 문구도 연결한 화면에 따라 다른 승인 원본을 만든다', () => {
  const layout = draftFrom(proposal, project, { id: 'layout' });
  const composer = draftFrom(proposal, project, { id: 'composer' });
  assert.equal(layout.source, composer.source);
  assert.notEqual(layout.digest, composer.digest);
  assert.equal(composer.manifest.frameId, 'composer');
});

const devicePolicy = {
  title: '모바일 PC 연결 승인', scenario: '선택한 PC를 연결한다',
  given: '등록된 PC가 연결 확인 화면에 표시된다', when: '사용자가 연결을 선택한다',
  then: '선택한 PC의 작업 목록을 표시한다',
};

test('작성한 정책은 선택한 화면과 해당 화면 버전에 고정된다', () => {
  const frame = { id: 'agent-phone-pair', commit: 'e'.repeat(40), artifact: 'b'.repeat(64) };
  const draft = documentDraftFrom(devicePolicy, project, frame);
  assert.match(draft.source, /그러면 선택한 PC의 작업 목록을 표시한다/);
  assert.equal(draft.manifest.interaction, documentInteraction);
  assert.equal(draft.manifest.commit, frame.commit);
  assert.notEqual(draft.digest, documentDraftFrom(devicePolicy, project, { ...frame, id: 'agent-phone-other' }).digest);
  assert.notEqual(draft.digest, documentDraftFrom(devicePolicy, project, { ...frame, artifact: 'f'.repeat(64) }).digest);
  assert.throws(() => documentDraftFrom({ ...devicePolicy, then: '작업을 볼 수 있다' }, project, frame));
});

test('정책 문서가 여러 시나리오의 제목과 조건, 행동, 기대 결과를 원래 순서로 표시한다', () => {
  const draft = documentDraftFrom(devicePolicy, project, { id: 'agent-phone-pair' });
  const source = draft.source + '\n  시나리오: 연결을 취소한다\n    조건 연결 요청이 열려 있다\n    만일 사용자가 취소한다\n    그러면 목록으로 돌아간다\n';
  const document = policyDocument(source);
  assert.deepEqual(document.sections.map(item => item.title), [devicePolicy.scenario, '연결을 취소한다']);
  assert.deepEqual(document.sections[0].steps, [
    { label: '조건', text: devicePolicy.given }, { label: '만일', text: devicePolicy.when }, { label: '그러면', text: devicePolicy.then },
  ]);
  assert.equal(policyDocument('기존에 작성한 자유 형식 정책'), null);
});

test('정책 문서가 공통 조건, 규칙, 예시 표와 단계의 첨부 내용을 보존한다', () => {
  const policy = policyDocument(`Feature: Application
  Background: Registration open
    Given registration is open
  Rule: Name is required
    Scenario Outline: Check an application
      Given the visitor enters <name>
        | field | value |
        | name  | test  |
      When the visitor submits
      Then the result is visible
      But no duplicate is created
        """
        <literal text>
        """
      Examples: Applicant names
        | name |
        | Ana  |
`);
  assert.equal(policy.sections[0].kind, 'background');
  const [scenario] = policy.sections[1].sections;
  assert.deepEqual(scenario.steps[0].table, [['field', 'value'], ['name', 'test']]);
  assert.deepEqual(scenario.steps[3], { label: '하지만', text: 'no duplicate is created', note: '<literal text>' });
  assert.deepEqual(scenario.examples[0].rows, [['name'], ['Ana']]);
});

test('정책 읽기 화면은 등록된 feature의 Markdown 펜스를 벗겨 시나리오를 표시한다', () => {
  const { source } = documentDraftFrom(devicePolicy, project, { id: 'agent-phone-pair' });
  const wrapped = ['```gherkin', source.trimEnd(), '```', ''].join('\r\n');
  assert.deepEqual(policyReadingView(wrapped), policyDocument(source));
});

test('혼합 Markdown 정책은 Gherkin과 일반 코드 및 주변 설명을 원래 순서로 표시한다', () => {
  const { source } = documentDraftFrom(devicePolicy, project, { id: 'agent-phone-pair' });
  const mixed = [
    '## 범위', '', '- **등록된 PC**', '', '| 값 |', '| --- |', '| 연결 |', '',
    '~~~feature', source.trimEnd(), '~~~', '', '```text', '별도 기록', '```', '', '### 참고',
  ].join('\n');
  const { html, gherkin } = policyReadingView(mixed);
  assert.match(html, /<h3>범위<\/h3>[\s\S]*<li><strong>등록된 PC<\/strong><\/li>[\s\S]*<table>/);
  assert.match(html, /data-policy-gherkin="0"[\s\S]*<pre><code class="language-text">별도 기록[\s\S]*<h4>참고<\/h4>/);
  assert.deepEqual(gherkin, [policyDocument(source)]);
});

test('지원하지 않는 Gherkin과 HTML은 읽기 화면에서 텍스트로 표시한다', () => {
  const source = [
    '<img src=x onerror="alert(1)">', '', '[링크](javascript:alert%281%29)', '',
    '```gherkin', '기능을 해석할 수 없는 텍스트', '```',
  ].join('\n');
  const { html, gherkin } = policyReadingView(source);
  assert.deepEqual(gherkin, []);
  assert.match(html, /&lt;img/);
  assert.match(html, /<pre><code class="language-gherkin">기능을 해석할 수 없는 텍스트/);
  assert.doesNotMatch(html, /<img|href=/);
});

test('정책 Markdown의 외부 링크는 새 탭에서 열리고 이미지는 대체 텍스트를 표시한다', () => {
  const source = [
    '[문서](https://example.com/docs)', '[문의](mailto:support@example.com)',
    '[로컬 경로](/internal)', '[파일](vscode://docs/overview)',
    '![<미리보기>](https://example.com/preview.png)',
  ].join('\n\n');
  const { html } = policyReadingView(source);
  assert.match(html, /<a href="https:\/\/example\.com\/docs" target="_blank" rel="noopener noreferrer">문서<\/a>/);
  assert.match(html, /<a href="mailto:support@example\.com" target="_blank" rel="noopener noreferrer">문의<\/a>/);
  assert.match(html, /<p>&lt;미리보기&gt;<\/p>/);
  assert.doesNotMatch(html, /href="(?:\/internal|vscode:)|<img/);
});

test('정책 Markdown 표는 인라인 스타일 없이 열 정렬을 보존한다', () => {
  const { html } = policyReadingView('| A | B | C |\n| :--- | :---: | ---: |\n| a | b | c |');
  assert.match(html, /<th class="policy-document-align-left">A<\/th>/);
  assert.match(html, /<td class="policy-document-align-center">b<\/td>/);
  assert.match(html, /<td class="policy-document-align-right">c<\/td>/);
  assert.doesNotMatch(html, /style=/);
});
