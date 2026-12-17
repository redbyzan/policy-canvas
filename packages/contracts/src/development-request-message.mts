interface DevelopmentBriefTextInput {
  batch?: {
    scope: { screen: { id: string; title: string }; build: { commit: string } }[];
    tasks: { frameId: string; instruction: string; contribution?: string }[];
    story?: { actor: string; goal: string; value: string };
  };
  change?: {
    description: string;
    instruction?: string;
    policy?: { title: string; digest: string };
    elementEdit?: unknown;
    scope: string[];
    inspected: number;
    findings: { kind: 'conflict' | 'review'; title: string; scenario?: string; reason: string; sourcePath?: string }[];
    references?: { path: string }[];
  };
  gherkin: string;
}

interface DevelopmentRequestMessageOptions {
  projectId: string;
  requestId: string;
  notice?: boolean;
  origin?: string;
  approvalUrl?: string;
}

interface ApprovedDevelopmentRequestMessageOptions {
  projectId: string;
  requestId: string;
  approvedVersion: string;
  origin: string;
  cwd: string;
  cli: string;
  node: string;
}

// Both copied and queued requests ask the developer to approve before implementation.
const skillGuidance = '구현 전에 policy-canvas 스킬의 Receive a development brief 및 Handoff and CI 절차를 읽고 따르세요. ' +
  '대상 저장소와 기준 커밋을 확인한 뒤 승인된 정책과 요청 범위에서 구현하세요. ' +
  '변경 파일과 시나리오별 테스트 결과(통과, 실패, 미실행)를 보고하세요. ' +
  '정책의 의미를 바꿔야 하면 다시 검토를 요청하세요. 반려되었거나 이전 버전인 요청에서는 구현을 시작하지 마세요.';

/** Plain-text brief shown in the inbox and the approval dialog. */
export function developmentBriefText(brief: DevelopmentBriefTextInput): string {
  const { batch, change, gherkin } = brief;
  if (batch) {
    const byScreen = new Map(batch.scope.map(item => [item.screen.id, item]));
    const tasks = batch.tasks.map(({ frameId, instruction, contribution }) => {
      const { screen, build } = byScreen.get(frameId)!;
      return '• ' + screen.title + ' (' + screen.id + ', ' + build.commit.slice(0, 12) + ') · ' +
        [contribution, instruction].filter(Boolean).join(' · ');
    });
    return [
      ...(batch.story ? ['사용자 스토리', batch.story.actor, '목표 · ' + batch.story.goal,
        '사용자 가치 · ' + batch.story.value, ''] : []),
      '화면별 개발 범위', ...tasks, '', '승인된 공통 정책과 화면별 검증 기준', gherkin,
    ].join('\n');
  }
  if (!change) return gherkin;
  return [change.description, '',
    ...(change.instruction ? ['작업지시', change.instruction, ''] : []),
    ...(change.policy ? ['시안 연결 정책', change.policy.title + ' · ' + change.policy.digest, ''] : []),
    ...(change.elementEdit ? ['선택 요소 변경 전후', JSON.stringify(change.elementEdit, null, 2), ''] : []),
    '개발 작업 범위', ...change.scope.map(item => '• ' + item), '',
    '검토한 정책 ' + change.inspected + '개',
    ...change.findings.map(item => '• ' + [item.kind === 'conflict' ? '충돌 후보' : '영향 확인',
      item.title, item.scenario, item.reason, item.sourcePath].filter(Boolean).join(' · ')),
    ...(change.references?.length ? ['', '화면 등록 근거 파일', ...change.references.map(({ path }) => '• ' + path)] : []),
    ...(gherkin ? ['', '연결할 정책 초안', gherkin] : [])].join('\n');
}

/** Prompt copied or queued for a single inbox request. */
export function developmentRequestMessage({ projectId, requestId, notice = false, origin, approvalUrl }: DevelopmentRequestMessageOptions): string {
  const target = 'projectId=' + projectId + ', requestId=' + requestId;
  const inbox = origin && new URL('/p/' + projectId + '/?' + new URLSearchParams({ inbox: requestId }), origin).href;
  const handoff = approvalUrl && '이 자동 요청에 한해 도구가 지원하면 아래 승인창 주소의 token 값을 handoffToken으로 전달하세요. ';
  const fallback = approvalUrl && ('MCP 호출이 실패하거나 도구에 handoffToken 매개변수가 없으면 바로 이 Codex 대화에서 ' +
      'open_in_codex 도구를 호출하세요. target.type은 browser이고 target.url은 다음 전체 주소입니다. ' + approvalUrl +
      ' 주소의 일부를 빼지 말고 도구로 실제 패널을 연 뒤 사용자에게 승인 또는 반려를 맡기세요. ' +
      '이 승인창 주소는 답변에 복사하지 마세요. 저장된 개발 승인이 확인될 때까지 구현하지 마세요. ');
  return (notice ? 'Policy Canvas에 새 개발 요청이 도착했습니다. ' : '') +
    (inbox ? '요청 원본: ' + inbox + ' 이 요청과 같은 로컬 캔버스에 연결된 MCP를 사용하세요. ' : '') +
    'policy_canvas_confirm_development_request MCP 도구를 ' + target + '로 호출하여 사용자에게 개발 승인 여부를 물어보세요. ' +
    (handoff || '') + (fallback || '브라우저 승인 주소가 반환되면 그 승인창을 사용자에게 보여 주세요. MCP로 승인창을 열 수 없으면 사용자에게 캔버스 전송함에서 이 요청의 개발 승인 검토를 열어 승인 여부를 선택해 달라고 요청하세요. ') +
    '도구가 status=approved와 승인된 지시서를 돌려주면 개발을 진행하세요. ' +
    '사용자의 개발 승인이 확인될 때까지 구현을 시작하지 말고 기다리세요. ' + skillGuidance;
}

export function approvedDevelopmentRequestMessage({ projectId, requestId, approvedVersion, origin, cwd, cli, node }: ApprovedDevelopmentRequestMessageOptions): string {
  const quote = (arg: string) => "'" + arg.replaceAll("'", "'\"'\"'") + "'";
  const command = [node, cli, 'development-requests', '--url', origin, '--project', projectId, '--request', requestId].map(quote).join(' ');
  return [
    '개발자가 Policy Canvas에서 개발을 승인했습니다. 같은 대화에서 승인된 지시서를 읽고 개발을 시작하세요.',
    '다음 명령으로 실행 중인 캔버스에서 요청을 조회하세요.',
    command,
    '요청 ID는 ' + requestId + '이며 승인 버전은 ' + approvedVersion + '입니다.',
    '응답의 request.status가 approved이고 request.id와 version이 일치할 때 진행하세요. 완료·반려·변경된 요청에서는 작업을 시작하지 마세요.',
    '같은 대화에서 이미 이 요청의 구현을 시작했다면 기존 작업을 이어가세요.',
    '캔버스를 실행한 제품 체크아웃은 ' + cwd + '입니다. 해당 체크아웃에서 지시서의 저장소와 기준 커밋을 검증하고 지시서에 명시된 범위만 변경하세요.',
    skillGuidance,
  ].join('\n');
}
