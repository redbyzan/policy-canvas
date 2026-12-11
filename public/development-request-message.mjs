// Shared by the browser copy button and the automatic Codex notice so both give a coding agent
// the same short instructions. The connected form defers entirely to the existing developer
// approval tool; the ordinary form only reads the brief and waits for the developer's own
// instruction, which is not a second approval gate.
const skillGuidance = '구현 전에 policy-canvas 스킬의 Receive a development brief 및 Handoff and CI 절차를 읽고 따르세요. ' +
  '대상 저장소와 기준 커밋을 확인한 뒤 승인된 정책과 요청 범위에서 구현하세요. ' +
  '변경 파일과 시나리오별 테스트 결과(통과, 실패, 미실행)를 보고하세요. ' +
  '정책의 의미를 바꿔야 하면 다시 검토를 요청하세요. 반려되었거나 이전 버전인 요청에서는 구현을 시작하지 마세요.';

export function developmentRequestMessage({ projectId, requestId, connected, notice = false, origin }) {
  const target = 'projectId=' + projectId + ', requestId=' + requestId;
  const inbox = origin && new URL('/p/' + projectId + '/?' + new URLSearchParams({ inbox: requestId }), origin).href;
  if (connected) {
    return (notice ? 'Policy Canvas에 새 개발 요청이 도착했습니다. ' : '') +
      (inbox ? '요청 원본: ' + inbox + ' 이 요청과 같은 로컬 캔버스에 연결된 MCP를 사용하세요. ' : '') +
      '이 세션의 policy_canvas_confirm_development_request MCP 도구를 ' + target + '로 호출하여 개발자에게 확인을 요청하세요. ' +
      '도구가 status=approved와 승인된 지시서를 돌려준 경우에만 개발을 진행하세요. ' +
      '개발자 승인이 보류 중이거나 도구를 사용할 수 없으면 구현을 시작하지 말고 사용자에게 알린 뒤 기다리세요. ' + skillGuidance;
  }
  return 'Policy Canvas의 policy_canvas_development_requests MCP 도구를 ' + target + '로 호출하여 개발지시서를 열고, ' +
    '승인 정책과 화면 버전을 확인하세요. 확인한 뒤에는 개발자에게 어떻게 진행할지 지시를 물어보고, ' +
    '지시를 받기 전에는 구현을 시작하지 마세요. ' + skillGuidance;
}
