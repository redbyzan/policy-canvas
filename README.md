# 정책 캔버스

정책 대화, 승인한 Gherkin 원문, 실행 가능한 제품 프레임을 연결하는 독립 웹 제품입니다. 첫 시범은 이 Mac에서 실행하는 단일 PM 작업 공간과 일반 챗봇의 질문·응답 시나리오를 제공합니다.

## Mac 시범 실행

Node.js 22.13 이상, ChatGPT 구독으로 로그인한 Codex CLI 또는 데스크톱 앱과 제품 화면 소스의 읽기 권한이 필요합니다. 이 비공개 코드 저장소는 Codex의 `unad` 로컬 프로젝트 안에 `policy-canvas/`로 둡니다.

1. 이 폴더에서 `npm ci`를 실행합니다.
2. UI 시범 기준이 된 제품 워크트리의 커밋은 `16a610199f85ee81cd6433b3b038da8c2d7f7237`입니다. 해당 워크트리의 `unad-agent`에서 `npm ci`를 실행해 원래 제품 빌드 도구를 준비합니다.
3. `npm run import:chat -- /path/to/product-worktree/unad-agent`로 제품 카탈로그, 디자인 토큰과 기존 화면 캔버스 빌드를 연결합니다. 빌드 산출물은 로컬 `.local/project`에 저장합니다.
4. `npm run build`로 API와 검토 시범 화면을 빌드하고 `npm start` 후 [로컬 정책 캔버스](http://127.0.0.1:18473/)를 엽니다. 왼쪽 목록 또는 가운데 캔버스에서 제품 화면을 선택합니다. 빈 공간을 드래그하면 캔버스가 이동하고, 데스크톱에서 프레임 제목을 끌면 해당 화면의 위치가 이동합니다.

태블릿은 첫 화면을 읽기 크기로 열고 **이전**, **다음**과 **화면** 목록으로 탐색합니다. **속성**을 열면 선택한 화면의 정보, 정책과 AI 대화가 보입니다.

## 프로젝트 연결

상단 **프로젝트**에서 정책 캔버스와 U NAD Agent를 전환합니다. 캔버스는 이 브라우저에서 프로젝트마다 마지막으로 선택한 화면을 복원합니다. **저장소**에서 현재 프로젝트의 개발 요청 대상을 엽니다. 승인, 초안, 대화, 실행 검수는 해당 프로젝트에 저장합니다.

**프로젝트 목록 → 새 프로젝트**에서 이름을 등록합니다. 프로젝트별 **설정**에서 화면 빌드의 출처와 기준 커밋, 디자인 시스템의 출처와 버전, GitHub 대상 저장소를 확인하고 항목별로 저장합니다. 화면 빌드 변경 후에도 이전 승인 원문과 커밋을 **승인 기록**에서 확인합니다. UI 설정은 상태 폴더의 `project-settings.json`에 저장합니다.

기존 U NAD Agent는 `POLICY_CANVAS_PROJECT`와 `POLICY_CANVAS_STATE`를 사용합니다. 기존 설치에서 사용하던 Mac의 `.local/projects.json`도 지원합니다. 별도 검수용 등록부는 `POLICY_CANVAS_PROJECTS`로 지정합니다. 아래처럼 프로젝트마다 고유 ID, 이름, GitHub 저장소와 검증된 화면 빌드 폴더를 지정합니다. 폴더의 상대 경로는 등록부 파일을 기준으로 해석합니다.

```json
[
  {
    "id": "policy-canvas",
    "name": "정책 캔버스",
    "repository": "redbyzan/policy-canvas",
    "directory": "canvas-project"
  }
]
```

정책 캔버스 자체를 화면으로 등록할 때는 `npm run import:canvas -- <기존 canvas.html> <새 폴더> <캡처한 제품 커밋> <캔버스 PNG> <검수 패널 PNG>`로 화면 빌드를 만듭니다. 등록부는 출력 폴더를 가리킵니다. 가져온 화면의 정책은 [승인 원문](policies/projects/connection.feature)에 연결합니다. 각 추가 프로젝트의 작업 상태는 상태 루트의 `projects/<id>/workspace.json`에 저장합니다.

### 선택할 화면 빌드와 디자인 시스템 등록

Mac에서 관리하는 `.local/project-sources.json`에 선택 항목을 추가하고 서버를 다시 시작합니다. 별도 설치에서는 `POLICY_CANVAS_SOURCES`로 파일을 지정합니다. `directory`와 `file`의 상대 경로는 원본 등록부를 기준으로 해석합니다. `projectId`가 있으면 그 프로젝트에만 표시됩니다. 초기 연결에 적용할 항목은 `defaultFor`로 지정합니다.

```json
{
  "builds": [
    { "id": "canvas-next", "label": "다음 화면 빌드", "source": "정책 캔버스 캡처", "directory": "canvas-next", "projectId": "policy-canvas" }
  ],
  "designSystems": [
    { "id": "canvas-design-v1", "label": "정책 캔버스 디자인 시스템", "source": "제품 DESIGN.md", "version": "1.0.0", "file": "DESIGN.md", "projectId": "policy-canvas" }
  ]
}
```

화면 빌드는 출처가 확인된 로컬 산출물을 등록하고, 디자인 시스템은 확인할 원본 파일을 등록합니다. 설정에서 선택한 식별자, 버전, 대상 저장소를 저장합니다. GitHub 이슈 발행 연동은 [이슈 #2](https://github.com/redbyzan/policy-canvas/issues/2)에서 추적합니다. 프로젝트 설정의 [승인 인수조건](policies/projects/settings.feature)을 `npm test`에서 검증합니다.

## 화면 중심 시범 흐름

1. PC에서 왼쪽 화면 목록, 가운데 캔버스, 오른쪽 작업 패널을 사용합니다. **정책** 또는 **AI 대화**를 열면 작업 대상이 고정됩니다. 다른 화면을 선택하면 **참고 추가** 또는 **작업 대상으로 전환**을 선택합니다. 정책 패널의 제목과 분류는 작업 대상을 표시합니다.
2. **기존 정책 찾기**에서 원문을 열고 **기존 정책 연결**을 누릅니다. Codex가 찾은 정책은 대화의 **기존 정책 검토**에서 같은 원문을 엽니다. 연결에는 원문의 버전이 저장됩니다.
3. **이 정책 수정안 작성**은 연결한 원문을 Codex에 전달합니다. 조건·동작·결과를 합의하고 **Gherkin 초안 작성**을 선택합니다. **초안 검토**를 누르면 같은 작업 패널에 **변경점**, **Gherkin 원문**, **화면 미리보기**가 열립니다. **대화로 돌아가기** 또는 **수정 요청**을 누르면 기존 대화와 미전송 입력을 이어서 사용합니다.
4. Gherkin 원문을 연 뒤 **이 버전 승인**을 누릅니다. 승인할 때 서버가 확인한 원문과 작업 화면이 현재 초안에 일치하는지 검증합니다. 이전 승인본은 새 초안을 검토하는 동안 계속 표시됩니다.
5. **승인한 프로토타입 검수**는 실행 계약이 있는 일반 챗봇 프레임에서 작동합니다. 검수 문장을 보내고 **응답 완료**를 누르면 같은 대화의 질문과 최종 답변을 검증하고 결과를 저장합니다.

초안이나 제품 빌드가 변경되면 현재 정책에 대한 승인·검수 요건을 다시 확인합니다. 브라우저의 확대·축소는 가운데 캔버스의 프레임에 적용합니다.

### 다음 지시문 제안

AI 정책 대화를 처음 열면 작업 화면 이름이 담긴 시작 문장을 표시합니다. Codex가 답하면 같은 화면의 대화 맥락에서 다음 요청 한 줄을 제안합니다. 입력창이 비어 있을 때 제안을 보여 줍니다. PC에서는 `Tab` 또는 `→`로 넣고 모바일·태블릿에서는 스페이스 키도 사용합니다. 수락한 제안은 편집 가능한 입력 상태로 전환됩니다. **보내기**로 문장을 전송합니다.

## 읽기 전용 React 검토 시범

`npm ci && npm run typecheck && npm run build`를 실행한 뒤 기존 `npm start`로 기동합니다. [모바일 AI FDE 검토 시범](http://127.0.0.1:18473/review-pilot?screen=agent-phone-thread-fde)에서 선택 화면의 승인 정보와 Gherkin 원문을 읽습니다. 수정 초안을 검토하는 동안에는 앞서 승인한 원문을 계속 표시합니다.

시범은 API와 같은 출처의 `GET /api/review-pilot?screen=<frame-id>`를 사용합니다. 응답은 선택한 화면과 승인 원문 필드를 포함합니다. **기존 작업 화면으로 돌아가기**에서 같은 화면의 캔버스로 돌아가 편집·승인합니다. 기존 진입 주소 `/`만 사용할 때는 `npm run build --workspace @policy-canvas/api`로 API만 빌드합니다.

`apps/web`은 React 화면, `apps/api`는 Express·TypeScript 서버, `packages/contracts`는 서버와 브라우저의 읽기 응답 검증을 담당합니다. npm 워크스페이스와 루트 잠금 파일을 사용합니다. `npm start`와 `node server.mjs`는 빌드한 API를 실행합니다. API는 기존 포트에서 HTML과 API를 함께 제공하고 기기 게이트웨이는 기존 진입점으로 실행합니다.

## 반복 빌드 캐시

개발 중 API와 검토 화면을 반복해서 빌드할 때 `npm run build:cached`를 사용합니다. Turborepo가 두 워크스페이스의 `dist`만 로컬 캐시에서 복원합니다. 공유 검토 계약이 바뀌면 두 빌드가 다시 실행되고, API 타입 선언과 웹의 Vite 환경 변경은 사용하는 빌드를 무효화합니다.

배포용 빌드는 `npm run build`를 사용합니다. `npm test`는 API를 새로 컴파일한 뒤 인증, 저장, 승인 회귀 검증을 매번 실행합니다.

## 로컬 시범의 범위

- 서버가 루프백 주소에 바인딩된 단일 사용자 시범입니다. 저장은 Mac의 `.local/state/`에서 이루어집니다. 분리 검수에는 `POLICY_CANVAS_STATE`와 `POLICY_CANVAS_PORT`를 지정합니다.
- 정책 저장소와 모델 실행기는 이 Mac에 있습니다. 협업 계정, Windows 커넥터, Claude 연결과 다중 시나리오는 후속 구현 범위입니다.
- 모델 호출은 Mac Codex App Server의 기존 로그인으로 실행합니다. 토큰이나 로그인 파일을 가져오지 않고 계정 종류만 확인합니다. 대화는 격리 권한 프로필과 MCP 비활성화 상태를 확인한 뒤 보내고, 프레임은 합성 계정을 사용합니다.
- 연결된 채팅 제품의 스타일, 폰트, A2UI 렌더러는 해당 프로젝트 빌드에서 가져옵니다. 이 웹 제품의 로컬 검수 결과는 네이티브 배포판의 사용자 인수 검수와 구분합니다.
- 이음오피스 공개 소스의 [실행 파일 탐색](https://github.com/pblsketch/ieumoffice/blob/be72c3a344ab4f870dd7955a51890d77b517fbc7/packages/ai-provider/src/subscription/locate.ts#L725-L822)과 [Codex 연결](https://github.com/pblsketch/ieumoffice/blob/be72c3a344ab4f870dd7955a51890d77b517fbc7/packages/ai-provider/src/codex-app-server.ts)을 참고했습니다. 프로토콜은 [Codex App Server 문서](https://learn.chatgpt.com/docs/app-server)를 따릅니다.

## 기기 연결

- HTTPS 주소는 `https://canvas.reord.kr`입니다. Cloudflare Tunnel은 이 Mac의 루프백 게이트웨이로 연결합니다.
- 등록된 갤럭시 탭에서 Tailscale을 켜고 연결 주소를 엽니다. 일회용 연결 코드가 HTTPS 브라우저 세션으로 교환되면 해당 브라우저에서 위 주소를 다시 열어 접근합니다. 새 브라우저에서는 안내 화면의 **기기 연결하기**를 누릅니다.
- `scripts/device-gateway.mjs`의 연결 주소는 지정한 Tailnet IP에 바인딩합니다. 접속이 승인된 기기에서 캔버스가 렌더링되면 기기 종류와 브라우저 종류만 검증 기록에 남깁니다. 상태 파일과 서명 키는 Mac 로컬에 둡니다.

`npm test`로 Gherkin·카탈로그 연결과 API 승인 순서 회귀를 확인합니다.

## 에이전트 전체 화면을 연결하기

제품 화면 프레임은 에이전트 `main`의 고정 커밋에서 캡처합니다. 데스크톱은 실제 채팅 렌더러, 모바일은 동일한 PWA 셸과 A2UI 렌더러를 사용합니다. 사용자·업무 데이터는 합성 입력으로 구성합니다. 외부 사이트와 운영 데이터 요청은 캡처 중 차단합니다.

제품 워크트리에서 `npm ci`를 실행합니다. Chrome, `cwebp`, `playwright-core`가 설치된 환경에서 새 폴더로 가져옵니다.

```sh
POLICY_CANVAS_PLAYWRIGHT=/path/to/playwright-core \
npm run import:agent -- /path/to/main/unad-agent /path/to/chat-policy/unad-agent /path/to/new-agent-screens
```

가져오기 결과를 `.local/project/agent-screens/`에 설치한 뒤 캔버스 서버를 다시 시작합니다. 화면별로 제품 커밋과 캡처 크기를 확인할 수 있습니다. 이전 채팅 프레임의 승인과 검수는 기존 채팅 빌드에 계속 연결합니다.

캔버스는 선택된 화면을 먼저 표시하고 캔버스에서 보이는 이미지부터 불러옵니다. 화면 로딩을 복구하려면 **다시 불러오기** 또는 [이미지 화면 목록](https://canvas.reord.kr/screens)을 엽니다.

화면 목록에서 분류와 **정책 미연결**을 선택합니다. 연결한 규칙에는 승인된 채팅 UI 원문과 에이전트 정책 브랜치의 활성 등록 원문을 표시합니다. 저장소 원문을 열면 적용 시나리오와 근거를 확인할 수 있습니다. OS 네이티브 창, 외부 사이트 본문, 고객별 임베드 화면은 에이전트의 공용 화면 프레임 범위에서 제외합니다.

선택한 화면의 상단 작업 버튼에서 **정책 검수**, **정책 생성**, **정책 초안**을 엽니다. 연결된 정책은 원문과 등록된 실행 시나리오를 표시합니다. 정책 생성에서는 조건·동작·기대 결과를 직접 입력하거나 AI 대화에서 초안을 작성합니다. 승인한 원문은 선택한 화면과 해당 화면의 빌드에 연결합니다. 실행 시나리오가 등록된 화면에서 프로토타입을 실행합니다.

태블릿 가로 방향의 넓은 화면에서는 정책과 AI 작업 패널이 캔버스 오른쪽에 열립니다. 세로에서 Gherkin 원문을 연 뒤 **원문 확대**를 누르면 작업 대상과 버전을 표시한 채 원문을 전체 화면에서 읽습니다. **캔버스와 함께 보기**를 누르면 캔버스와 정책 패널로 돌아옵니다. 작업 대상별로 대화와 승인 기록을 저장하고 미전송 입력과 참고 화면은 열린 탭에서 유지합니다.
