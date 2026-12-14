// One brief set of Gherkin writing rules shared by every AI authoring path
// (policy conversation, screen authoring and the guided workflow). It adds quality
// guidance only; each path keeps its own output fields, fixed pilot cases and approval rules.
export const gherkinWritingGuidance = [
  'Gherkin 작성 지침: 시나리오 하나에는 업무 동작 하나와 관찰 가능한 결과를 선언형으로 씁니다. 클릭 순서나 내부 구현이 아니라 합의한 업무 규칙을 서술하세요.',
  '화면이나 입력의 UI 규칙은 사용자가 실제로 합의한 경우에만 포함하세요.',
];
// Dialogue paths may still ask; a closed-output path (guided workflow) has no question field.
export const askFirstGuidance = '합의되지 않았거나 불확실한 정책은 추측하지 말고 먼저 질문하세요.';
export const omitUnresolvedGuidance = '합의되지 않았거나 불확실한 정책은 추측하지 말고 시나리오에서 제외하세요.';
