import type { Frame, Message } from '../../../../lib/policy.mjs';

type SuggestionDevice = Pick<Navigator, 'userAgent' | 'platform' | 'maxTouchPoints'> & {
  userAgentData?: { mobile?: boolean };
};
type SuggestionKey = Pick<KeyboardEvent,
  'key' | 'defaultPrevented' | 'isComposing' | 'keyCode' | 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey'>;
type SuggestionInput = Pick<InputEvent, 'cancelable' | 'defaultPrevented' | 'isComposing' | 'inputType' | 'data'>;

export function suggestedComposerText(frame: Pick<Frame, 'title'> | undefined, history: readonly Message[]) {
  if (!frame?.title) return undefined;
  if (!history.length) return '‘' + frame.title + '’에서 어떤 동작을 정책으로 정할지, 먼저 확인할 질문을 해 주세요.';
  const answer = history.at(-1);
  return answer?.role === 'assistant' ? answer.followUp : undefined;
}

export function supportsSpaceAcceptance({ userAgent, platform, maxTouchPoints, userAgentData }: SuggestionDevice) {
  return Boolean(userAgentData?.mobile || /Android|iPhone|iPad|iPod/i.test(userAgent) ||
    (platform === 'MacIntel' && maxTouchPoints > 1));
}

export function isSuggestionKey(event: SuggestionKey, spaceEnabled: boolean) {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
      event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return false;
  return event.key === 'Tab' || event.key === 'ArrowRight' || (spaceEnabled && event.key === ' ');
}

export function isVirtualSpace(event: SuggestionInput, spaceEnabled: boolean) {
  return spaceEnabled && event.cancelable && !event.defaultPrevented && !event.isComposing &&
    event.inputType === 'insertText' && event.data === ' ';
}
