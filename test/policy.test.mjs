import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contract, draftFrom } from '../lib/policy.mjs';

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
