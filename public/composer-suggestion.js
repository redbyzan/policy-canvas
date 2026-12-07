export function supportsSpaceAcceptance({ userAgent, platform, maxTouchPoints, userAgentData }) {
  return Boolean(userAgentData?.mobile || /Android|iPhone|iPad|iPod/i.test(userAgent) ||
    (platform === 'MacIntel' && maxTouchPoints > 1));
}

export function isSuggestionKey(event, spaceEnabled) {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
      event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return false;
  return event.key === 'Tab' || event.key === 'ArrowRight' || (spaceEnabled && event.key === ' ');
}

export function isVirtualSpace(event, spaceEnabled) {
  return spaceEnabled && event.cancelable && !event.defaultPrevented && !event.isComposing &&
    event.inputType === 'insertText' && event.data === ' ';
}
