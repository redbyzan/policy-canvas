import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contract, documentDraftFrom, documentInteraction, draftFrom } from '../lib/policy.mjs';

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
