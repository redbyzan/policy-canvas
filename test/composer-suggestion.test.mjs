import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildPrompt, normalizeFollowUp } from '../lib/policy.mjs';
import { isSuggestionKey, isVirtualSpace, suggestedComposerText, supportsSpaceAcceptance } from '../apps/api/dist/browser/composer-suggestion.js';

test('제안을 받는 키와 한글 조합 입력을 구분한다', () => {
  for (const key of ['Tab', 'ArrowRight']) {
    assert.equal(isSuggestionKey({ key }, false), true, key);
    assert.equal(isSuggestionKey({ key, isComposing: true }, true), false, key);
    assert.equal(isSuggestionKey({ key, keyCode: 229 }, true), false, key);
    assert.equal(isSuggestionKey({ key, shiftKey: true }, false), false, key);
  }
  assert.equal(isSuggestionKey({ key: ' ' }, false), false);
  assert.equal(isSuggestionKey({ key: ' ' }, true), true);
  assert.equal(isSuggestionKey({ key: 'Enter' }, true), false);
  const beforeInput = { cancelable: true, inputType: 'insertText', data: ' ' };
  assert.equal(isVirtualSpace(beforeInput, true), true);
  assert.equal(isVirtualSpace(beforeInput, false), false);
  assert.equal(isVirtualSpace({ ...beforeInput, isComposing: true }, true), false);
  assert.equal(isVirtualSpace({ ...beforeInput, inputType: 'insertFromPaste' }, true), false);
  assert.equal(supportsSpaceAcceptance({ userAgent: 'Android SM-X900', platform: 'Linux', maxTouchPoints: 5 }), true);
  assert.equal(supportsSpaceAcceptance({ userAgent: 'Macintosh', platform: 'MacIntel', maxTouchPoints: 5 }), true);
  assert.equal(supportsSpaceAcceptance({ userAgent: 'Windows', platform: 'Win32', maxTouchPoints: 10 }), false);
});

test('한 줄 후속 제안을 검증하고 수락 전 제안을 다음 대화 입력에서 제외한다', () => {
  assert.equal(normalizeFollowUp('  첨부 버튼을 다시 켜는 조건을 정리해 주세요.  '), '첨부 버튼을 다시 켜는 조건을 정리해 주세요.');
  for (const invalid of [null, ' ', '첫 줄\n둘째 줄', 'a'.repeat(241), 'https://example.test 접속']) {
    assert.equal(normalizeFollowUp(invalid), undefined);
  }
  const prompt = buildPrompt([{ role: 'assistant', text: '확정한 원문', followUp: '전송되지 않은 제안' }],
    'chat', undefined, { title: '챗봇', surface: '챗봇' }, true);
  assert.match(prompt, /확정한 원문/);
  assert.doesNotMatch(prompt, /전송되지 않은 제안/);
});

test('첫 AI 대화의 빈 입력창에 작업 화면별 시작 문장을 안내한다', () => {
  const frame = { title: '챗봇 대화' };
  assert.match(suggestedComposerText(frame, []), /챗봇 대화.*먼저 확인할 질문/);
  assert.match(suggestedComposerText({ title: 'AI FDE 대화' }, []), /AI FDE 대화/);
  assert.equal(suggestedComposerText(undefined, []), undefined);
  assert.equal(suggestedComposerText(frame, [{ role: 'assistant', followUp: '첫 번째 조건을 정리해 주세요.' }]),
    '첫 번째 조건을 정리해 주세요.');
  assert.equal(suggestedComposerText(frame, [{ role: 'assistant', text: '합의했습니다.' }]), undefined);
});
