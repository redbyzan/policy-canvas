# 정책 캔버스

[English quick start](#quick-start-in-english)

정책 대화, 승인한 Gherkin 원문, 실행 가능한 제품 프레임을 연결하는 독립 웹 제품입니다. 첫 시범은 이 Mac에서 실행하는 단일 PM 작업 공간과 일반 챗봇의 질문·응답 시나리오를 제공합니다.

처음 사용한다면 작업 유형에 맞는 절차를 스크린샷과 함께 따라 하세요. [사용자 매뉴얼](https://policy-canvas.reord.kr/manual/)

## 프로젝트에 설치

개발자가 제품 저장소에 한 번 연결합니다. PM은 브라우저에서 화면과 Gherkin 원문을 검토하고, 승인한 정책으로 개발 요청을 전달합니다.

Node.js 22.13 이상을 사용합니다. 기존 프로젝트를 처음 가져올 때는 프로젝트 루트에서 패키지와 통합 스킬을 설치합니다.

```sh
npm install --save-dev --save-exact --foreground-scripts @redbyzan/policy-canvas@0.23.0
```

1. Codex에서 `$policy-canvas`, Claude Code에서 `/policy-canvas`를 실행합니다. 에이전트에게 현재 프로젝트의 화면, 디자인 시스템, 토큰, 컴포넌트와 기존 Gherkin 정책을 조사해 `policy-canvas.manifest.json`을 작성하도록 요청합니다.
2. 생성된 목록과 정책 연결을 확인한 뒤 아래 명령으로 등록하고 실행합니다.

```sh
npm exec -- policy-canvas onboard --manifest policy-canvas.manifest.json
npm exec -- policy-canvas dev
```

3. PM은 실행 기기의 브라우저에서 CLI가 표시한 주소를 엽니다. 화면을 선택하고 **정책**에서 기존 원문을 열거나 초안을 작성합니다. Gherkin 원문을 검토하고 **이 버전 승인**을 누릅니다. 실행 가능한 프로토타입이 연결되어 있으면 해당 시나리오를 검수합니다. **개발 요청**에서 승인본과 연결된 화면 정보를 확인하고 **수신함에 보내기**를 누릅니다.
4. 개발자는 승인한 Gherkin을 프로젝트에 반영하고 시나리오를 기존 테스트에 연결합니다. PR의 CI에서 `npm exec -- policy-canvas check --base origin/main`을 실행합니다.

이미 가져온 화면 빌드가 있다면 `npm exec -- policy-canvas init --project-build .policy-canvas/build --port 18479`에서 빌드 경로를 지정하고 `dev`를 실행합니다. 로컬 대화와 승인 작업 상태는 `.policy-canvas/state/`에 저장합니다.

### 정책 캔버스 통합 스킬

터미널에서 `npm install --foreground-scripts`로 설치하고 설정 질문에 `y`를 누르면, 스킬과 Codex MCP를 프로젝트에 함께 등록합니다. 스킬은 `.agents/skills/`와 `.claude/skills/`에 설치되고, MCP는 프로젝트의 `.codex/config.toml`에 추가됩니다. 기존 `policy_canvas` MCP 항목과 사용자가 편집한 스킬 파일은 보존합니다. 자동화에서 두 설정을 미리 선택하려면 `POLICY_CANVAS_SETUP=1`을 사용합니다. 스킬만 설치하는 기존 옵션은 `POLICY_CANVAS_INSTALL_SKILL=1`입니다. 설치 때 설정을 건너뛰었다면 `npm rebuild --foreground-scripts @redbyzan/policy-canvas`로 설정을 다시 실행할 수 있습니다. Codex에서는 `$policy-canvas`, Claude Code에서는 `/policy-canvas`로 스킬을 불러옵니다.

기존 프로젝트의 첫 설정에는 [온보딩 절차](skills/policy-canvas/references/onboarding.md)를 사용합니다. 에이전트가 정리한 근거와 화면 캡처를 `npm exec -- policy-canvas onboard --manifest policy-canvas.manifest.json`으로 검증·등록합니다. 제품 화면, 디자인 시스템, 토큰과 컴포넌트 미리보기를 캔버스에 열고 화면에서 연결된 디자인 프레임으로 이동합니다. 기존 정책 원문과 검토 초안은 각각 표시합니다. 사람이 초안을 편집기로 가져와 저장하고 Gherkin을 확인한 뒤 승인합니다.

제품 화면을 편집하려면 온보딩 매니페스트의 `frames[].html`에 프로젝트 디자인 시스템을 적용한 실행 HTML, SHA-256, 간격 토큰을 등록합니다. 선택한 영역은 해당 토큰으로 기본 여백을 편집할 수 있습니다. 특정 속성이나 값이 필요한 영역은 선택적으로 섹션 규칙을 지정합니다. [HTML 등록 형식과 확인 절차](skills/policy-canvas/references/onboarding.md#register-editable-html)

HTML 화면의 영역을 클릭하면 **시안 만들기** 또는 **질문 보내기**를 선택할 수 있습니다. **섹션 수정** 모드에서는 버튼이나 입력창이 있는 영역도 선택할 수 있습니다.

AI 대화의 **새 화면**은 프로젝트 디자인 설정에 `screenCatalog`를 연결하면 사용할 수 있습니다. AI가 카탈로그의 레이아웃, 컴포넌트, 간격 토큰을 조합해 만든 시안을 확인한 뒤 **캔버스에 등록**을 누릅니다. 등록한 HTML은 같은 프로젝트의 화면 목록과 섹션 수정에 바로 나타납니다. 요청한 Gherkin은 해당 화면에 승인 대기 초안으로 저장됩니다. [AI 화면 구성 카탈로그와 작업 흐름](skills/policy-canvas/references/onboarding.md#compose-a-screen-in-ai-chat)

빌드는 `.policy-canvas/onboarded/` 아래에 저장합니다. 같은 프로젝트 ID로 다시 가져오면 이전 승인 기록을 유지합니다. 화면 캡처나 출처 리비전이 달라진 화면은 현재 버전의 승인 요건을 다시 확인합니다. 이미 별도 빌드를 설정한 프로젝트에서는 CLI가 제시하는 `dev --project-build` 경로로 온보딩 결과를 미리 봅니다. 검수와 전달 절차는 [정책 작업 흐름](skills/policy-canvas/references/policy-workflow.md)을 참조하세요.

### 코딩 에이전트에서 정책 검수

정책 캔버스 소스 저장소에는 Codex용 `.codex/config.toml`, Claude Code용 `.mcp.json`과 양쪽의 프로젝트 스킬이 포함됩니다. `npm ci`와 `npm run build`를 실행하고, 화면이 등록된 로컬 캔버스를 시작한 뒤 새 에이전트 대화에서 프로젝트 설정을 승인하세요. 사용 중인 캔버스가 `http://127.0.0.1:18473`에서 실행되면 Claude Desktop의 Browser 미리보기에도 연결합니다. 포트가 다르면 `.claude/launch.json`의 주소를 맞춥니다.

npm 설치에서 설정을 선택하면 Codex 프로젝트 MCP에 `policy_canvas`가 등록됩니다. 설치 전에 Codex 대화가 열려 있었다면 앱의 MCP 설정에서 **Restart**를 선택해 새 설정을 적용합니다. Claude Code에 수동으로 추가할 때는 명령을 `node`, 인수를 `["node_modules/@redbyzan/policy-canvas/scripts/policy-canvas.mjs", "mcp"]`로 지정합니다. MCP는 프로젝트 설정의 포트를 사용합니다. 필요하면 끝에 `--url http://127.0.0.1:<port>`를 추가합니다.

사용자가 표시된 Gherkin 버전을 채팅에서 명시적으로 승인하면 에이전트는 프로젝트 ID, 화면 ID, 검토한 지문과 `authorization: "explicit-user-approval"`로 `policy_canvas_approve`를 호출해 캔버스에 기록합니다. 에이전트는 같은 지문의 승인 여부를 조회한 뒤 구현을 이어갑니다. 검수 링크에서도 직접 승인할 수 있습니다. [검수 절차](skills/policy-canvas/references/agent-review.md)

#### 터미널에서 검토하고 승인

사람이 터미널에서 특정 초안을 직접 보고 그 버전만 승인할 수 있습니다. 프로젝트의 `policy-canvas dev` 인스턴스가 실행 중이어야 합니다. `--url`은 `http://127.0.0.1:<포트>`만 허용하며 생략하면 프로젝트 설정의 포트를 씁니다. 프로젝트나 화면이 하나뿐이면 `--project`, `--screen`을 생략할 수 있습니다.

```sh
npm exec -- policy-canvas review --project <프로젝트 ID> --screen <화면 ID>
npm exec -- policy-canvas approve --project <프로젝트 ID> --screen <화면 ID> --digest <지문> --revision <리비전>
npm exec -- policy-canvas review-status --project <프로젝트 ID> --screen <화면 ID> --digest <지문>
```

- `review`는 제목, Gherkin 원문, 지문, 승인 상태, 승인에 쓸 리비전을 표시합니다. 제어 문자와 방향 전환 문자는 `⟦U+XXXX⟧`로 표시하며 저장된 원문은 바꾸지 않습니다.
- `approve`는 대화형 터미널에서만 동작합니다. 지문과 리비전이 현재 초안과 같은지 확인하고 원문을 보여 준 뒤 `approve <지문 앞 8자>`를 입력해야 기록합니다. 자동 승인 옵션은 없습니다. 비대화형 입력, 입력 취소(EOF/Ctrl-C), 다른 입력은 아무것도 기록하지 않고 종료 코드 1을 반환합니다. 확인 사이에 초안이나 작업 공간이 바뀌면 서버가 거절하며 `review`부터 다시 실행합니다. 같은 지문이 이미 승인되어 있으면 기록과 승인자를 바꾸지 않고 종료 코드 0으로 알립니다.
- `review-status`는 그 지문이 현재 승인본일 때만 종료 코드 0이며, 아니면 `pending`·`changed`·`stale`·`missing` 진단을 출력합니다.
- 권한은 로컬 운영자 계정에 있습니다. macOS·Linux에서 `dev`가 저장소에서 제외되는 `.policy-canvas/state/cli-approval.key`(0600)를 만들고 서버가 파일 소유권과 요청 서명을 검증합니다. 서버가 승인자(`os:<계정>`), 채널(`cli`), 시각을 기록합니다. 다른 환경에서는 캔버스 또는 MCP에서 승인하세요. 프로젝트 설정의 승인 이력과 MCP가 같은 승인 기록을 읽습니다.

실행 중인 로컬 시안은 제품 빌드의 `project.json`에 `reviewPrototypes`로 등록합니다. 화면 ID, MCP 검수 응답의 `review.digest`, 시안 이름과 브라우저가 접속할 로컬 URL을 지정합니다. 등록한 지문이 현재 버전과 일치하면 검수 링크의 **프로토타입** 탭에서 시안을 엽니다.

### 코딩 에이전트에 개발지시서 보내기

1. 화면의 정책을 승인하고 **코딩 에이전트에 보내기**를 누릅니다. 대상 프로젝트, 저장소, 화면 버전과 Gherkin 원문을 확인한 뒤 **수신함에 보내기**를 선택합니다.
2. Codex 세션을 자동 연결했다면 그 대화에 개발 승인 요청이 도착합니다. 직접 전달할 때는 **에이전트에 붙여넣을 문구 복사**를 눌러 같은 캔버스에 연결된 Codex 또는 Claude Code 세션에 붙여넣습니다. 직접 편집한 화면 요청의 문구는 전송함에서 복사합니다.
3. 에이전트는 `policy_canvas_confirm_development_request`로 사용자에게 개발 승인 여부를 묻습니다. 사용자가 승인하면 에이전트가 `policy_canvas_development_requests`로 정확한 요청을 읽어 저장소와 기준 커밋을 확인한 뒤 구현합니다. 정책을 수정했다면 새 버전을 승인하고 다시 보냅니다.
   요청이 승인된 정책이고 이 Canvas 서버의 제품 루트에서 정책 파일 원문과 시나리오 이름이 `policies/implementations.json` 등록과 정확히 일치하면, 조회 결과에 참고용 `verificationTargets`(정책 파일, 시나리오, 등록된 테스트 이름, `.policy-canvas/config.json`의 `scenarioBindings`에 연결된 npm 스크립트 이름)가 함께 표시됩니다. 일치하지 않거나 오래된 연결, 화면 변경 요청, 반려된 요청에는 표시하지 않으며 MCP는 명령을 실행하지 않습니다. 이 값은 승인된 지시서의 버전이나 지문에 포함되지 않습니다.

보낸 지시서는 캔버스의 프로젝트 상태에 저장됩니다. 개발자의 MCP도 같은 캔버스 인스턴스에 연결합니다. 다른 컴퓨터에서 권한이 있는 캔버스에 접속할 때는 프라이빗 포트 포워딩을 사용하고 MCP 명령에 `mcp --url http://127.0.0.1:<로컬포트>`를 지정합니다. 에이전트가 직접 전달된 요청의 승인창을 열 수 없으면 사용자가 캔버스 전송함에서 **개발 승인 검토**를 눌러 선택할 수 있습니다. 승인 후 포워딩된 MCP에서도 해당 지시서를 읽을 수 있습니다. 같은 지시서를 다시 보내면 기존 ID가 표시됩니다.

#### 기존 Codex 세션에 자동으로 알리기 (PoC)

Policy Canvas MCP를 연결한 Codex 세션에서 제품 저장소를 열고 다음 명령으로 캔버스를 실행합니다.

```sh
npm exec -- policy-canvas dev --codex-thread current
```

`current`는 명령을 실행한 세션의 `CODEX_THREAD_ID`를 사용합니다. 일반 터미널에서는 `current` 자리에 연결 대상의 세션 UUID를 지정합니다. 대상 세션을 열어 두고 `queue` 명령을 지원하는 Codex 앱 또는 CLI를 사용합니다. PM이 지시서를 보내면 로컬 캔버스가 해당 세션에 요청 ID를 알리고, Codex가 MCP에 개발자 확인을 요청합니다. 승인창에서 확인한 프로젝트, 기준 커밋과 Gherkin의 버전에 한해 구현을 진행합니다. PM은 캔버스의 **전송함**에서 전송, 알림, 개발 승인 대기, 승인 또는 반려 상태를 확인합니다. 개발 승인은 정책 승인과 별도로 기록됩니다.

같은 로컬 설치판에서 대상 세션을 재시작 후에도 유지하려면 `.policy-canvas/config.json`의 `codexThread`에 대상 세션 UUID를 지정할 수 있습니다. 실행 시 `--codex-thread`가 이 값보다 우선하고, `--codex-thread off`는 해당 실행에서 알림 연결을 끕니다. 연결 전에 저장된 화면 변경 요청은 **Codex 세션에 알리기**로 같은 요청 ID를 연결된 세션에 알릴 수 있습니다. 대상 대화에서 승인창을 열기 전에는 전송함의 **직접 승인으로 전환**으로 기존 대화 연결을 해제하고 승인 여부를 선택할 수 있습니다. 전송함은 수신함 저장과 Codex 알림 등록을 따로 표시합니다.

다른 체크아웃에서 캔버스를 실행하는 경우 대상 Codex 세션의 `policy_canvas` MCP에 캔버스를 실행한 체크아웃을 `cwd`로 지정하고, `mcp --url`에는 현재 캔버스의 로컬 주소를 지정합니다. 기존 Codex 대화에서 MCP를 호출할 수 없으면, 같은 대화의 브라우저 패널에 해당 요청의 개발 승인창을 엽니다. 두 경로 모두 개발자가 확인한 요청 버전에 승인 또는 반려를 기록합니다.

Codex가 기본 확인창을 표시하지 않거나 창에서 응답을 제출하지 않은 경우, MCP Apps를 지원하는 클라이언트에는 **개발 승인 카드**를 반환합니다. 개발자는 카드에서 Gherkin 원문과 대상 저장소를 확인하고 **개발 승인** 또는 **반려**를 선택합니다. 창이 자동으로 거절되거나 닫히면 전송함에는 **개발 승인 대기**가 표시됩니다.

자동으로 받은 요청의 브라우저 패널이나 MCP 승인 카드에서 **개발 승인**을 누르면 캔버스가 해당 Codex 세션에 승인된 요청 ID와 버전을 보냅니다. Codex는 로컬 CLI로 지시서를 다시 읽고, 승인 상태와 버전 및 대상 체크아웃을 확인한 뒤 개발을 시작합니다.

### 정책 검증 연결

`.policy-canvas/config.json`의 `scenarioBindings`에 정책 파일 경로와 시나리오 이름을 `::`로 연결한 키를 등록합니다. 값은 제품 저장소에 이미 등록한 npm 스크립트 이름입니다.

```json
{
  "scenarioBindings": {
    "policies/chat/conversation.feature::질문을 먼저 표시하고 같은 대화의 답변을 이어 표시한다": "test:chat-reply-order"
  },
  "removalBindings": {}
}
```

CI는 비교 기준 브랜치를 가져온 뒤 `npm exec -- policy-canvas check --base origin/main`을 실행합니다. 검사는 변경된 정책을 구문 분석하고 연결한 npm 스크립트에 정책 파일 경로와 시나리오 이름을 전달합니다. 삭제한 정책은 `removalBindings`에 경로와 제거 확인 스크립트를 등록합니다. CI 실행에는 모델 연결이 필요하지 않습니다. Gherkin 단계의 실제 동작 확인은 프로젝트 테스트가 담당합니다. 제품 코드만 바뀐 PR에서도 승인된 동작을 검증하도록 관련 테스트를 제품의 일반 CI에 포함하세요. 직접 HTML 요소 수정에서 생성한 요청은 검수 자료를 첨부하고 `policy_canvas_complete_development_request`로 완료를 기록할 수 있습니다.

화면 요약에서 **편집 시안**, **실행 프로토타입**, **제품 테스트**를 열 수 있습니다. 편집 시안은 화면 변경과 적용 여부를, 실행 프로토타입은 동작과 수동 관찰 결과를 보여줍니다. **제품 테스트**는 `policies/implementations.json`에 등록한 제품 코드와 테스트 결과를 보여줍니다. 구현과 테스트 연결 방법은 이 저장소의 동일한 파일에서 확인할 수 있습니다.

제품 저장소에서 `npm exec -- policy-canvas verify-implementation --project <프로젝트-ID>`를 실행하면 연결한 Node.js 테스트를 실행하고 결과를 기록합니다. 제품 테스트 상세는 Node.js와 Cucumber의 현재 판정 및 실행 오류를 각각 표시합니다. 정책이나 파일이 바뀌면 연결을 확인할 수 있는 이전 판정은 버전과 시각을 포함해 이력에 표시됩니다.

개발 시작 전의 전체 커밋 SHA를 구현 연결의 `baseCommit`에 기록하면 **구현 코드**에서 연결 파일의 추가·변경분을 볼 수 있습니다. Cucumber 테스트는 정확한 정책 `.feature`와 시나리오에 `cucumber.support`로 단계 정의 파일을, `cucumber.inputs`로 함께 버전을 확인할 테스트 의존 파일을 연결합니다. 여러 시나리오에서 같은 파일을 확인할 때는 등록부의 `cucumberInputGroups`에 경로 목록을 정의하고 각 시나리오의 `cucumber.inputGroup`에서 그 이름을 지정합니다. `npm exec -- policy-canvas dev --cucumber local`로 시작하면 캔버스에서 등록된 Cucumber 시나리오를 실행할 수 있습니다. 포트가 겹치면 `--port <포트>`를 지정합니다.

새로 등록한 화면은 개발 완료 대기에서 시작합니다. 개발자가 실제 제품 코드와 Cucumber 단계를 연결한 뒤 `npm exec -- policy-canvas complete-implementation --project <프로젝트-ID> --screen <화면-ID> --policy <정책파일>`을 실행하면 해당 화면과 버전의 테스트가 열립니다. 화면 ID는 개발 요청 또는 화면의 검토 링크에 있는 `screen` 값입니다. 연결된 정책·코드·테스트가 바뀌면 개발 완료와 검증 결과를 다시 기록합니다.

제품 빌드 파일과 로컬 작업 상태는 프로젝트에서 관리합니다. 기본 설치로 HTML Review Bridge의 검토 파일을 가져올 수 있습니다.

## Quick start in English

Policy Canvas lets a product team review screens, approve Gherkin policies and hand them off for implementation. Use Node.js 22.13 or later and run these commands from your product repository:

```sh
npm install --save-dev --save-exact --foreground-scripts @redbyzan/policy-canvas@0.23.0
```

In a terminal, use `npm install --foreground-scripts` and answer `y` to install the shared project skill and register the Policy Canvas MCP server in `.codex/config.toml`. Use `POLICY_CANVAS_SETUP=1` to opt in to both from automation, or `POLICY_CANVAS_INSTALL_SKILL=1` to install only the skill. If you skip setup, run `npm rebuild --foreground-scripts @redbyzan/policy-canvas`. Existing Policy Canvas MCP entries and locally edited skill files are preserved.

1. Invoke `$policy-canvas` in Codex or `/policy-canvas` in Claude Code. Ask the agent to inventory the product screens, design system, tokens, components and existing Gherkin in `policy-canvas.manifest.json`. Review that inventory and the policy links.
2. Import the manifest and start the app:

```sh
npm exec -- policy-canvas onboard --manifest policy-canvas.manifest.json
npm exec -- policy-canvas dev
```

3. Open the address printed by the CLI. Select a screen, review or draft the Gherkin in the policy tab and approve the version you reviewed. Run the scenario when a working prototype is connected. Download the development request and share it with the developer.
4. Add the approved Gherkin to the product repository, bind each changed scenario to an existing npm test in `scenarioBindings`, and run `npm exec -- policy-canvas check --base origin/main` in pull request CI.

If you already have a screen build, run `npm exec -- policy-canvas init --project-build .policy-canvas/build --port 18479` with its path, then run `dev`. See the [onboarding manifest reference](https://github.com/redbyzan/policy-canvas/blob/main/skills/policy-canvas/references/onboarding.md) and the [policy workflow](https://github.com/redbyzan/policy-canvas/blob/main/skills/policy-canvas/references/policy-workflow.md).

When you opt into setup during installation, Codex uses the project MCP configuration installed by the package. For a manual Claude Code connection, configure a project MCP server named `policy_canvas` with command `node` and arguments `["node_modules/@redbyzan/policy-canvas/scripts/policy-canvas.mjs", "mcp"]`. When you explicitly approve the displayed Gherkin in chat, the agent records it through `policy_canvas_approve` with the reviewed digest and `authorization: "explicit-user-approval"`. You can also approve at the Canvas review link. The agent checks that digest before implementing. The Policy Canvas source checkout already includes both client configurations.

To send an approved screen policy, choose **코딩 에이전트에 보내기** (Send to coding agent) and review the brief. In an existing Codex chat, run `npm exec -- policy-canvas dev --codex-thread current` to test automatic delivery. The outbox tracks the developer's separate approval decision. Codex Desktop can receive the inline MCP card metadata. Button rendering depends on the host.


## Mac 시범 실행

Node.js 22.13 이상, ChatGPT 구독으로 로그인한 Codex CLI 또는 데스크톱 앱과 제품 화면 소스의 읽기 권한이 필요합니다. 소스로 실행할 때는 정책 캔버스 저장소를 로컬에 체크아웃합니다.

1. 이 폴더에서 `npm ci`를 실행합니다.
2. UI 시범 기준이 된 제품 워크트리의 커밋은 `16a610199f85ee81cd6433b3b038da8c2d7f7237`입니다. 해당 워크트리의 `unad-agent`에서 `npm ci`를 실행해 원래 제품 빌드 도구를 준비합니다.
3. `npm run import:chat -- /path/to/product-worktree/unad-agent`로 제품 카탈로그, 디자인 토큰과 기존 화면 캔버스 빌드를 연결합니다. 빌드 산출물은 로컬 `.local/project`에 저장합니다.
4. `npm run build`로 API와 검토 시범 화면을 빌드하고 `npm start` 후 [로컬 정책 캔버스](http://127.0.0.1:18473/)를 엽니다. 캔버스 또는 상단 **화면 목록**에서 제품 화면을 선택합니다. 빈 공간을 드래그하면 캔버스가 이동하고, 데스크톱에서 프레임 제목을 끌면 해당 화면의 위치가 이동합니다.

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

정책 캔버스 자체를 화면으로 등록할 때는 `npm run import:canvas -- <기존 canvas.html> <새 폴더> <캡처한 제품 커밋> <캔버스 PNG> <검수 패널 PNG>`로 화면 빌드를 만듭니다. 등록부는 출력 폴더를 가리킵니다. 가져온 화면의 정책은 [승인 원문](policies/projects/connection.feature)에 연결합니다. JSON 저장을 사용하는 경우 추가 프로젝트의 작업 상태는 상태 루트의 `projects/<id>/workspace.json`에 저장합니다.

### 선택할 화면 빌드와 디자인 시스템 등록

Mac에서 관리하는 `.local/project-sources.json`에 선택 항목을 추가하고 서버를 다시 시작합니다. 별도 설치에서는 `POLICY_CANVAS_SOURCES`로 파일을 지정합니다. `directory`와 `file`의 상대 경로는 원본 등록부를 기준으로 해석합니다. `projectId`가 있으면 그 프로젝트에만 표시됩니다. 초기 연결에 적용할 항목은 `defaultFor`로 지정합니다.

```json
{
  "builds": [
    { "id": "canvas-next", "label": "다음 화면 빌드", "source": "정책 캔버스 캡처", "directory": "canvas-next", "projectId": "policy-canvas" }
  ],
  "designSystems": [
    { "id": "canvas-design-v1", "label": "정책 캔버스 디자인 시스템", "source": "제품 DESIGN.md", "version": "1.0.0", "file": "DESIGN.md", "projectId": "policy-canvas", "editContract": "design-edit.json" }
  ]
}
```

화면 빌드는 출처가 확인된 로컬 산출물을 등록하고, 디자인 시스템은 확인할 원본 파일을 등록합니다. 설정에서 선택한 식별자, 버전, 대상 저장소를 저장합니다. GitHub 이슈 발행 연동은 [이슈 #2](https://github.com/redbyzan/policy-canvas/issues/2)에서 추적합니다. 프로젝트 설정의 [승인 인수조건](policies/projects/settings.feature)을 `npm test`에서 검증합니다.

### 승인본을 제품 이슈로 전달

PM PC에서 설치한 캔버스를 `policy-canvas dev`로 실행한다. 같은 OS 계정에서
`gh auth login --hostname github.com`으로 연결한 계정은 대상 비공개 저장소의
Contents 쓰기와 Issues 쓰기 권한이 필요하다. 캔버스는 로컬 `gh` 인증을 사용한다.

전달할 제품 빌드는 `project.json`에 `"offlineHandoff": {"frameId":"layout"}`을
포함한다. 해당 화면의 `chat.html`은 인증과 외부 요청 없이 실행하는 합성
프로토타입이어야 한다. 화면의 CSS, 스크립트, 이미지 등 필요한 자료는 HTML에
포함한다. 제품에서 불러오는 채팅 시범 빌드는 이 계약을 생성한다.

1. 정책 탭에서 Gherkin을 작성하고 원문을 승인한다.
2. **프로토타입 검수**를 열어 적용한 디자인과 Gherkin 동작을 확인하고 관찰 결과를 기록한다.
3. **개발 요청 보내기**를 열어 대상 저장소, 원문과 파일을 확인하고 전송한다.
4. 개발자는 생성된 이슈에서 커밋에 고정된 `policy.feature`, `prototype.html`,
   `manifest.json`을 받는다. HTML 파일을 브라우저로 열어 승인 시나리오를 실행한다.

결과물은 연결된 비공개 저장소의 요청 전용 브랜치에 저장한다. 이슈 등록 상태가
불명확하면 다시 조회해 기존 이슈를 찾는다. 브랜치를 유지하면 다른 PC에서도
이슈의 커밋 링크로 같은 버전을 받을 수 있다.

### 디자인 시스템 기반 화면 수정

프로젝트에서 선택한 디자인 시스템의 `editContract`를 사용합니다. 구조화된 디자인 시스템 JSON을 `file`에 직접 연결해도 됩니다. 프로젝트 설정에서 별도 시스템을 선택하기 전에는 화면을 가져올 때 내보낸 `project.json`의 `designEdit`을 사용합니다. 기존 Markdown 디자인 시스템은 그대로 열람하며, 화면 수정 기능에는 등록 컴포넌트와 허용 변경을 명시한 계약을 연결합니다.

```json
{
  "frameId": "layout",
  "component": "unad_chat_composer",
  "domId": "composer",
  "label": "메시지 입력창",
  "property": "margin-block-end",
  "baseline": "--space-5",
  "spacing": { "--space-3": 12, "--space-4": 16, "--space-5": 20 }
}
```

공용 컴포넌트는 제품 카탈로그의 ID를 사용합니다. 다른 영역은 편집 계약의 `regions`에 프레임 ID, 편집 규칙 ID, HTML 선택자, 속성, 원본 값을 등록합니다. [유나드 대화 화면의 영역 규칙](pilot/unad-chat-design-regions.json)은 헤더와 상담 목록을 정의합니다. 영역에서 토큰 목록을 생략하면 계약의 기본 목록을 사용합니다. 원본 값이 0이면 `baseline`에 숫자 0을 기록합니다.

서버는 모델이 반환한 토큰을 프로젝트의 허용 목록과 대조합니다. 실행 프레임은 선택자가 유일한 요소를 가리키는지와 실제 토큰 및 원본 속성값을 확인합니다. 편집 규칙을 갱신한 뒤 설정을 저장하면 새 기준이 적용됩니다. 영역별 시안은 원본 화면 빌드와 디자인 규칙에 연결해 저장합니다.

## 화면 없는 도구·API 정책

프로젝트의 **도구·API**에서 대상별로 Gherkin 초안을 저장하고, 원문과 기대 계약을 확인한 뒤 승인합니다. **검수 실행**에서 실제 응답과 기대 계약을 확인합니다. 통과한 버전은 **개발 요청**에서 승인 원문, 계약, 검수 기록과 그 파일들의 지문을 비공개 GitHub 이슈로 전달합니다. 보내기 직전에 같은 검수기를 한 번 더 실행해 제품 리비전과 응답이 바뀌었는지 확인합니다. 같은 승인과 저장소로 이미 전달한 작업은 기존 이슈에 연결합니다.

설치한 프로젝트에서는 운영자가 `.policy-canvas/operations.local.json`에 도구·API를 등록합니다. 소스에서 서버를 직접 실행할 때는 `POLICY_CANVAS_OPERATION_REGISTRY`에 같은 파일을 지정합니다. 프로젝트별 설정이며 브라우저에서는 등록된 대상만 선택합니다. Gherkin 초안은 자유롭게 작성하고 승인합니다. 실행 검수에는 등록부의 `feature`와 승인 원문이 정확히 일치해야 합니다. 원문을 바꾸면 검수기를 수정하고 등록부의 원문을 갱신합니다.

```json
{
  "unad-agent": [{
    "id": "health",
    "policyId": "example.health",
    "title": "서비스 상태 조회",
    "protocol": "http",
    "operation": "GET /healthz",
    "directory": "/absolute/path/to/developer-checkout",
    "script": "policy:probe:health",
    "feature": "Feature: Health\n  Scenario: Read status\n    Then the service is healthy\n",
    "expected": { "status": 200 }
  }]
}
```

로컬 등록부는 프로젝트의 신뢰된 npm 스크립트만 가리킵니다. 검수기는 합성 인증과 서명되지 않은 응답 데이터처럼 외부 전송 가능한 관측값만 모아 표준 출력에 `{ "revision": "<40자리 Git SHA>", "observed": { "status": 200 } }`를 하나 출력합니다. 브라우저 입력은 스크립트 인자나 인증에 전달되지 않습니다. 기존 설치에 등록부를 처음 추가할 때는 `.policy-canvas/.gitignore`에 `operations.local.json`을 추가하세요.

## 화면 중심 시범 흐름

캔버스 위에서 Mac은 **⌘ + 스크롤**, Windows는 **Ctrl + 스크롤**로 커서 아래 위치를 기준으로 확대·축소합니다. 캔버스에 열린 HTML 화면에서도 같은 조합을 사용합니다.

1. 캔버스나 상단 **화면 목록**에서 화면을 선택하면 오른쪽에 연결된 정책과 실행 시나리오가 표시됩니다. 태블릿에서 검토 패널을 열려면 상단의 **화면 검토**를 누릅니다.
2. **정책 보기**에서 선택한 화면의 Gherkin 원문을 읽고, **프로토타입 보기**에서 확인할 시나리오를 실행합니다. 실행 시나리오의 정책은 **이 시나리오의 정책 보기**에서 엽니다. 정책이 없는 화면에서는 **정책 만들기**를 누르고, **기존 정책 찾아 연결하기**에서 원문을 고르거나 초안을 작성합니다. 연결에는 원문의 버전이 저장됩니다.
3. **이 정책 수정안 작성**은 연결한 원문을 Codex에 전달합니다. 조건·동작·결과를 합의하고 **Gherkin 초안 작성**을 선택합니다. **초안 검토**를 누르면 같은 작업 패널에 **변경점**, **Gherkin 원문**, **화면 미리보기**가 열립니다. **대화로 돌아가기** 또는 **수정 요청**을 누르면 기존 대화와 미전송 입력을 이어서 사용합니다.
4. Gherkin 원문을 연 뒤 **이 버전 승인**을 누릅니다. 승인할 때 서버가 확인한 원문과 작업 화면이 현재 초안에 일치하는지 검증합니다. 이전 승인본은 새 초안을 검토하는 동안 계속 표시됩니다.
5. 실행 계약이 있는 승인본은 **프로토타입 → 검수 시작**으로 결과를 기록합니다. 검수 문장을 보내고 **응답 완료**를 누르면 같은 대화의 질문과 최종 답변을 확인하고 결과를 저장합니다.

AI 대화에서는 작업할 화면을 고정합니다. 대화 중 다른 화면을 선택하면 **참고 추가** 또는 **작업 대상으로 전환**을 선택합니다. 화면을 둘러보거나 정책을 읽는 경우에는 검토 패널이 현재 선택을 따라갑니다. 초안이나 제품 빌드가 변경되면 현재 정책에 대한 승인·검수 요건을 다시 확인합니다.

### PM 검토 프로토타입

일반 챗봇의 공용 대화 레이아웃을 연결한 로컬 서버에서 `/p/unad-agent/?screen=layout&review=pm`을 엽니다. **시나리오 실행**을 누르고 프레임에서 메시지를 보내면 사용자 말풍선과 같은 대화의 답변이 표시된 순서를 확인합니다. **Gherkin 원문 보기**에서 [검토용 정책 초안](pilot/pm-review.feature)을 읽습니다. **다른 실행 사례**에서는 합성 응답이 끝까지 도착하지 않는 경우를 확인합니다.

**변경 비교**에서 원본과 12px 여백 시안을 같은 실행 프레임으로 비교합니다. 이 화면의 결과는 해당 실행에서만 표시하며 정책 승인이나 제품 테스트 이력과 연결하지 않습니다.

### HTML Review Bridge로 화면 영역 선택

등록된 HTML 화면에서 **검토 가져오기 → Bridge에서 선택할 화면 열기**를 누릅니다. 새 탭에서 HTML Review Bridge의 DOM 정밀 모드를 켜고 대상 요소를 클릭해 코멘트를 저장합니다. Bridge에서 내보낸 `review.json`을 캔버스에서 가져옵니다.

코멘트를 선택하면 캔버스는 화면의 지문 또는 주소와 요소 위치를 확인합니다. Bridge가 웹 캡처의 지문과 주소를 남기지 않은 경우 **현재 화면에서 요소 찾기**를 누르면 위치와 문구 또는 요소 정보가 모두 일치하는 대상만 강조합니다. 선택한 요소와 **AI로 수정**에 채워진 코멘트를 확인합니다. 위치를 확인할 수 없으면 캔버스에서 직접 요소를 선택합니다.

기본 설치에 포함된 캔버스 선택기는 HTML Review Bridge의 v1 검토 파일을 읽습니다. 별도 번들 설정 없이 같은 요소에서 **직접 수정**으로 바꿨다가 **AI로 수정**으로 돌아갈 수 있습니다.

### 캔버스에서 화면 수정 시안 만들기

등록된 HTML 화면을 열면 하단 중앙에서 모드를 바꿀 수 있습니다. **직접 써 보기**에서는 버튼을 누르거나 값을 입력해 화면 동작을 확인합니다. **바꿀 곳 고르기**를 선택한 뒤 버튼, 제목, 이미지 또는 컨테이너를 누르면 해당 영역에 AI 수정을 요청하거나 직접 수정할 수 있습니다.

**직접 수정**에서 문구와 글자 모양을 바꾸고, 크기 입력칸 또는 캔버스의 모서리 손잡이로 크기를 조절합니다. **위치**에서 가로·세로 이동량을 입력하거나 캔버스에서 선택한 요소를 직접 끕니다. 자동 배치 안에서는 상위 영역 기준 정렬도 선택할 수 있습니다. **모양과 여백**에서 색상, 모서리 둥글기, 안쪽 여백을 조절합니다. 안쪽 여백은 좌우·위아래를 묶거나 네 방향을 따로 설정할 수 있습니다. **테두리**에서 선 모양, 굵기, 색상과 프로젝트 색상 토큰을 설정합니다. 기존 요소를 감싸는 컨테이너는 **상위 영역**으로 선택합니다. 컨테이너의 자동 배치에서 방향, 정렬, 간격과 줄바꿈을 지정하면 실제 HTML 요소의 위치가 함께 바뀝니다. 자동 배치 컨테이너를 선택하고 자식 요소를 직접 끌면 삽입선이 표시되고 이웃 요소가 바로 자리를 바꿉니다. 요소에 키보드 초점을 두고 방향키로도 순서를 변경할 수 있습니다.

**AI로 수정**에서 자연어로 요청하면 캔버스는 직접 수정한 시안과 프로젝트의 디자인 시스템, 컴포넌트와 토큰을 이어서 사용합니다. 열린 영역에서 실행 취소와 다시 실행으로 직접 수정과 AI 수정 단계를 오갈 수 있습니다.

공용 대화 레이아웃 시범에서는 **AI로 화면 수정**을 열어 메시지 입력창의 등록된 여백 토큰을 변경할 수 있습니다.

**원본 보기 ↔ 수정 시안 보기**로 전후를 비교합니다. **시안 적용**은 해당 화면 빌드의 캔버스에 시안을 저장합니다. **시안 버리기**로 수정 전 시안으로 돌아가거나 **원본 복원**으로 제품 빌드 상태를 다시 표시합니다. 화면 동작을 바꾸려면 정책 탭에서 Gherkin을 검토합니다.

화면 요소 변경을 개발로 전달할 때는 **시안 적용**에서 작업지시를 적고 **적용하고 개발 요청 보기**를 선택한 뒤 전송함에서 **개발 요청 보내기**를 누릅니다. 개발자는 수신함에서 대상 요소의 선택자, 변경 전후 값, 작업지시와 기준 커밋을 확인합니다. 화면 표시만 바꾼 요청에는 별도 Gherkin을 작성할 필요가 없습니다.

구현을 커밋할 때 커밋 메시지의 마지막 단락에 `Policy-Canvas-Request: <개발 요청 ID>`를 추가합니다. 캔버스를 실행한 제품 체크아웃에서 `npm exec -- policy-canvas complete-request --project <프로젝트 ID> --request <개발 요청 ID>`를 실행합니다. 전송함에 **개발 완료**, 구현 커밋과 변경 파일이 표시됩니다. 실행 결과는 제품의 테스트로 검증합니다.

**프로젝트 관리 → 개발 수신함**에서 받은 요청을 선택한 뒤 **검수 자료 추가**를 엽니다. 프로젝트에 있는 파일은 로컬 경로를 입력하고, 다른 위치의 파일은 파일 선택을 사용합니다. HTML 보고서는 브라우저에서 열리고 PNG, JPEG, WebP 이미지는 수신함 안에서 바로 확인합니다. 보고서의 스타일과 이미지는 HTML 안에 포함해 저장하세요. 첨부본은 해당 로컬 캔버스의 요청에 보관되며, MCP 수신함도 같은 자료 링크를 반환합니다.

터미널의 `policy-canvas development-requests --project <프로젝트 ID> [--request <요청 ID>]`로 수신함과 첨부 링크를 조회합니다. `policy-canvas attach-evidence --project <프로젝트 ID> --request <요청 ID> --file reports/검수보고.html`로 프로젝트 안의 검수 파일을 첨부합니다. MCP에서는 `policy_canvas_development_requests`, `policy_canvas_attach_development_evidence`, `policy_canvas_complete_development_request`를 사용합니다.

만들어 둔 시안은 **프로토타입 → AI 수정 시안 → 시안 실행**에서 확인합니다. 한 화면에 시안이 여러 개면 열어 볼 영역을 선택합니다.

### 캔버스에 참고 파일 올리기

HTML, 이미지(PNG, JPG, WebP), PDF, Markdown, PowerPoint(PPT/PPTX), Excel(XLS/XLSX), Word(DOC/DOCX) 파일을 캔버스에 놓으면 그 위치에 미리보기 카드가 생깁니다. **파일 올리기**로도 선택할 수 있습니다. 한 번에 최대 4개, 합계 8MB까지 올릴 수 있습니다.

카드에서 문서 페이지를 넘기거나 미리보기를 크게 볼 수 있습니다. **새 화면 만들기**와 **새 정책 만들기**는 파일이 참고 자료로 연결된 AI 대화를 엽니다. 프로젝트 디자인 시스템이 연결돼 있으면 화면 시안에 적용하며, 연결 전에는 캔버스 기본 디자인을 사용합니다.

HTML 미리보기는 스크립트 실행 없이 표시합니다. 로컬 캔버스 서버에서 PDF와 Office 문서를 미리 보려면 Poppler(`pdfinfo`, `pdftoppm`, `pdftotext`)가 필요합니다. Office 파일 변환에는 LibreOffice(`soffice` 또는 macOS의 `/Applications/LibreOffice.app`)도 필요합니다.

### AI 대화 전송과 응답

대화의 **정책·화면 제작**에서 정책과 실행 가능한 신청 폼을 준비합니다. 화면의 **프로토타입 실행**에서 입력에 따라 상태도와 결정표가 함께 바뀝니다. **검수 실행**은 빈 값, 공백, 유효한 값, 오류 수정 후 재제출의 기대 화면을 실제 결과와 비교합니다.

Gherkin 시나리오에 `@workflow-empty`, `@workflow-whitespace`, `@workflow-valid`, `@workflow-retry` 중 해당 태그를 붙이면 결정표에 연결됩니다. 기존에 등록한 실행 버전에서도 검수할 수 있으며, 실시간 전이는 새로 만든 프로토타입에 표시됩니다.

AI 대화 패널의 **대화 목록**에서는 현재 프로젝트의 이전 대화를 최근 활동 순으로 엽니다. **새 대화**를 누르면 캔버스에서 선택한 화면을 작업 대상으로 새 기록을 시작합니다. 목록에서 대화를 다시 열면 해당 작업 화면, 메시지, 첨부 파일과 대화에서 만든 화면 시안을 이어 볼 수 있습니다. 화면에 저장돼 있던 기존 대화도 목록에 표시됩니다.

PC에서는 답변에 마우스를 올리거나 복사 버튼에 키보드로 초점을 두면 왼쪽 아래에 복사 버튼과 응답 시간이 표시됩니다. 터치 화면에서는 답변 아래에 바로 표시합니다. 보낸 메시지의 복사 버튼과 전송 시간은 말풍선 오른쪽 아래에 표시합니다. 시간이 기록되기 전에 저장된 메시지에는 복사 버튼만 표시합니다.

AI 대화 탭 옆에 현재 대화의 화면 이름을 표시합니다. 입력창 하단의 모델 이름을 누르면 모델 목록이 열립니다. 여기서 다음 요청에 사용할 모델을 선택하거나 목록을 다시 불러옵니다. 태블릿 가로에서는 채팅 패널을 처음에 320px로 엽니다. 캔버스와 채팅 사이의 손잡이를 끌면 현재 너비가 표시되고, 손을 떼면 해당 브라우저에 너비를 저장합니다. 너비를 조절하는 동안 읽던 메시지 위치를 유지합니다. 손잡이에 키보드 초점이 있을 때 왼쪽·오른쪽 화살표로 조절하고 Home 키로 최소 너비로 돌아갑니다. 세로처럼 화면이 좁으면 AI 대화 패널이 작업 공간을 채웁니다.

위 화살표 버튼으로 보내면 현재 대화에서 질문 말풍선과 응답 진행 상태를 표시합니다. 응답을 기다리는 동안 같은 위치의 사각형 버튼으로 Codex 실행을 중지합니다. 중지한 요청은 대화 기록에 저장하지 않고, 보낸 내용을 입력창으로 돌려줍니다. 완료된 답변은 같은 대화에 이어서 표시합니다. 이전 메시지를 읽을 때는 **최신 메시지**로 맨 아래로 돌아갑니다. 그동안 새 답변이 도착하면 읽던 위치를 유지하고 버튼을 **최신 응답 보기**로 표시합니다. 전송 오류가 나면 입력 초안을 복구합니다. 응답을 기다리는 동안 다른 초안을 쓴 경우에는 작성 중인 글을 보존하고 중지하거나 오류가 난 메시지를 대화에 별도로 표시합니다.

입력창 왼쪽 아래의 **+**로 이미지와 파일을 한 번에 최대 4개, 합계 8MB까지 선택합니다. 보내기 전에는 입력창의 파일 이름을 눌러 이미지나 문서 내용을 미리 보고 **×**로 첨부를 제거합니다. 전송을 완료한 뒤에는 말풍선의 파일 이름에서 같은 미리보기를 엽니다. 이 버전에서 보낸 첨부 미리보기는 프로젝트 대화와 함께 보관합니다. Codex는 이미지(PNG, JPG, WebP)와 문서의 텍스트를 해당 요청에서 읽습니다. 텍스트 형식과 PDF, DOCX, XLSX를 지원하며 문서 미리보기는 추출된 텍스트를 표시합니다. PDF는 첫 20쪽의 텍스트를 읽으며 `pdftotext`가 필요합니다. DOCX와 XLSX는 Mac의 `python3`로 읽습니다.

### 다음 지시문 제안

AI 정책 대화를 처음 열면 작업 화면 이름이 담긴 시작 문장을 표시합니다. Codex가 답하면 같은 화면의 대화 맥락에서 다음 요청 한 줄을 제안합니다. 두 줄 높이의 입력창이 비어 있을 때 제안을 보여 주고, 사용 가능한 키를 제안 문장 끝에 표시합니다. PC에서는 `Tab` 또는 `→`로 넣고 모바일·태블릿에서는 스페이스 키도 사용합니다. 수락한 제안은 편집 가능한 입력 상태로 전환됩니다. **보내기**로 문장을 전송합니다.

## 읽기 전용 React 검토 시범

`npm ci && npm run typecheck && npm run build`를 실행한 뒤 기존 `npm start`로 기동합니다. [모바일 AI FDE 검토 시범](http://127.0.0.1:18473/review-pilot?screen=agent-phone-thread-fde)에서 선택 화면의 승인 정보와 Gherkin 원문을 읽습니다. 수정 초안을 검토하는 동안에는 앞서 승인한 원문을 계속 표시합니다.

시범은 API와 같은 출처의 `GET /api/review-pilot?screen=<frame-id>`를 사용합니다. 응답은 선택한 화면과 승인 원문 필드를 포함합니다. **기존 작업 화면으로 돌아가기**에서 같은 화면의 캔버스로 돌아가 편집·승인합니다. 기존 진입 주소 `/`만 사용할 때는 `npm run build -- --filter=@policy-canvas/api`로 API와 공유 계약을 빌드합니다.

`apps/web`은 React 화면, `apps/api`는 Express·TypeScript 서버, `packages/contracts`는 서버와 브라우저의 읽기 응답 검증을 담당합니다. npm 워크스페이스와 루트 잠금 파일을 사용합니다. `npm start`와 `node server.mjs`는 빌드한 API를 실행합니다. API는 기존 포트에서 HTML과 API를 함께 제공하고 기기 게이트웨이는 기존 진입점으로 실행합니다.

## Canvas AI의 정책 근거 조회

Canvas AI는 작업 화면에 연결된 정책과 시나리오를 **답변 근거**로 조회할 수 있습니다. `policies/implementations.json`에 등록한 테스트와 구현 구간도 조회 목록에 포함됩니다. 읽기 전용 로컬 MCP(`policy_context_list`, `policy_context_read`)로 목록을 본 뒤 필요한 항목만 한 번에 읽습니다. 실제로 읽은 자료는 답변 아래에 이름과 버전으로 표시합니다. 테스트 연결과 해당 버전에서 실행한 결과를 각각 확인할 수 있습니다. 기존 정책의 수정 초안은 AI가 그 정책의 원문을 읽고 버전이 유효한 경우에 저장됩니다. Codex에서 조회 도구 연결을 확인할 수 없는 경우 Canvas가 연결 오류를 표시합니다.

AI 대화에 웹 주소를 넣으면, Canvas AI가 해당 주소를 격리된 브라우저에서 열어 **렌더링된 텍스트**만 먼저 읽습니다(JavaScript로 그려진 문구 포함). 모양이나 배치가 중요하거나 텍스트만으로 부족할 때에만 AI가 `policy_context_screenshot`으로 같은 페이지의 스크린샷을 한 번 요청할 수 있습니다. 답변 아래 **웹 화면** 근거에는 실제로 읽은 최종 주소(쿼리·조각 제외)와 접힌 **근거 텍스트 보기**가 있고, 스크린샷을 성공적으로 만든 경우에만 **근거 스크린샷 보기**가 추가됩니다. 근거 텍스트는 AI에게 전달한 문자열 그대로이며 최대 6,000바이트로 잘릴 수 있습니다. 공개 HTTP·HTTPS 주소와 직접 지정한 로컬 개발 주소를 지원하고, 로그인이 필요한 화면은 로그인 페이지까지만 보일 수 있습니다. 화면 확인에는 Canvas를 실행하는 기기의 Chrome, Edge 또는 `npm exec -- playwright-core install chromium`으로 설치한 Chromium이 필요합니다.

## Turborepo 빌드와 검증

`npm run build`와 `npm run typecheck`는 Turborepo를 통해 공유 TypeScript 계약을 먼저 빌드합니다. `npm run build:cached`도 같은 로컬 캐시를 사용합니다. `npm test`는 필요한 API 산출물을 준비한 뒤 통합 테스트를 매번 실행합니다. `npm pack`은 기존 산출물을 비우고 전체 빌드를 실행합니다.

## 로컬 상태를 SQLite로 옮기기

설치한 프로젝트에서 Policy Canvas를 종료하고 프로젝트 루트에서 실행합니다.

```bash
npm exec -- policy-canvas storage migrate
npm exec -- policy-canvas dev
```

이관 명령은 `.policy-canvas/state`의 프로젝트 설정과 프로젝트별 워크스페이스를 검증한 뒤 `sqlite-storage/canvas.sqlite`로 전환합니다. 기존 JSON은 이관 시점의 원본으로 남습니다. 첨부, 등록 화면 산출물, Gherkin 원문, GitHub 전달 기록은 파일 경로를 유지합니다. 상태 폴더 하나에는 서버 한 개를 실행할 수 있습니다.

복구용 JSON이 필요하면 서버를 중지한 뒤 새 디렉터리로 내보냅니다. 내보낸 워크스페이스에는 이관 이후에 저장한 변경도 포함됩니다.

```bash
npm exec -- policy-canvas storage export --output ../policy-canvas-state-export
```

구버전으로 돌아갈 때는 내보낸 복사본을 별도 설치의 상태 폴더로 사용합니다. 이관한 설치에서 기존 JSON이 바뀌었거나 활성 SQLite 파일이 누락되면 서버가 시작을 중지합니다.

## 로컬 시범의 범위

- 서버가 루프백 주소에 바인딩된 단일 사용자 시범입니다. 저장은 Mac의 `.local/state/`에서 이루어집니다. 분리 검수에는 `POLICY_CANVAS_STATE`와 `POLICY_CANVAS_PORT`를 지정합니다.
- 정책 저장소와 모델 실행기는 이 Mac에 있습니다. 협업 계정, Windows 커넥터와 다중 시나리오는 후속 구현 범위입니다.
- 캔버스 AI의 모델 목록에서 Codex와 Claude Code를 선택합니다. Codex는 기존 ChatGPT 구독 로그인을 사용합니다. Claude Code는 캔버스 서버를 실행하는 기기에 2.1.248 이상을 설치하고 `claude auth login`으로 Claude 구독에 로그인합니다. 연결 상태가 바뀌면 모델 목록에서 **모델 다시 확인**을 누릅니다.
- 같은 대화에서 모델을 바꿔도 이전 메시지와 응답이 이어집니다. 캔버스는 CLI의 로그인 상태를 확인하며 토큰이나 로그인 파일을 복사하지 않습니다. 모델 실행에는 해당 요청에 허용된 정책 근거 조회 도구만 연결합니다.
- 연결된 채팅 제품의 스타일, 폰트, A2UI 렌더러는 해당 프로젝트 빌드에서 가져옵니다. 이 웹 제품의 로컬 검수 결과는 네이티브 배포판의 사용자 인수 검수와 구분합니다.
- 이음오피스 공개 소스의 [실행 파일 탐색](https://github.com/pblsketch/ieumoffice/blob/be72c3a344ab4f870dd7955a51890d77b517fbc7/packages/ai-provider/src/subscription/locate.ts#L725-L822)과 [Codex 연결](https://github.com/pblsketch/ieumoffice/blob/be72c3a344ab4f870dd7955a51890d77b517fbc7/packages/ai-provider/src/codex-app-server.ts)을 참고했습니다. 프로토콜은 [Codex App Server 문서](https://learn.chatgpt.com/docs/app-server)를 따릅니다.

## 로컬 접속과 터널링

각 개발자는 자신의 PC에서 프로젝트 디렉터리로 이동해 `npm exec -- policy-canvas dev`를 실행하고, 터미널에 표시된 로컬 주소를 브라우저에서 엽니다.

다른 기기에서 접속해야 할 경우, 개발 환경에 맞는 게이트웨이를 구성하고 `cloudflared` 같은 터널링 도구로 연결할 수 있습니다.

`npm test`로 Gherkin·카탈로그 연결과 API 승인 순서 회귀를 확인합니다.

## 에이전트 전체 화면을 연결하기

제품 화면 프레임은 에이전트 `main`의 고정 커밋에서 캡처합니다. 데스크톱은 실제 채팅 렌더러, 모바일은 동일한 PWA 셸과 A2UI 렌더러를 사용합니다. 사용자·업무 데이터는 합성 입력으로 구성합니다. 외부 사이트와 운영 데이터 요청은 캡처 중 차단합니다.

제품 워크트리에서 `npm ci`를 실행합니다. Chrome, `cwebp`, `playwright-core`가 설치된 환경에서 새 폴더로 가져옵니다.

```sh
POLICY_CANVAS_PLAYWRIGHT=/path/to/playwright-core \
npm run import:agent -- /path/to/main/unad-agent /path/to/chat-policy/unad-agent /path/to/new-agent-screens
```

가져오기 결과를 `.local/project/agent-screens/`에 설치한 뒤 캔버스 서버를 다시 시작합니다. 화면별로 제품 커밋과 캡처 크기를 확인할 수 있습니다. 이전 채팅 프레임의 승인과 검수는 기존 채팅 빌드에 계속 연결합니다.

캔버스는 선택된 화면을 먼저 표시하고 캔버스에서 보이는 이미지부터 불러옵니다. 화면 로딩을 복구하려면 **다시 불러오기**를 누르거나, 실행 중인 캔버스 주소에 `/screens`를 붙여 이미지 화면 목록을 엽니다.

화면 목록에서 분류와 **정책 미연결**을 선택합니다. 연결한 규칙에는 승인된 채팅 UI 원문과 에이전트 정책 브랜치의 활성 등록 원문을 표시합니다. 저장소 원문을 열면 적용 시나리오와 근거를 확인할 수 있습니다. OS 네이티브 창, 외부 사이트 본문, 고객별 임베드 화면은 에이전트의 공용 화면 프레임 범위에서 제외합니다.

선택한 화면의 상단 작업 버튼에서 **정책 검수**, **정책 생성**, **정책 초안**을 엽니다. 연결된 정책은 원문과 등록된 실행 시나리오를 표시합니다. 정책 생성에서는 조건·동작·기대 결과를 직접 입력하거나 AI 대화에서 초안을 작성합니다. 승인한 원문은 선택한 화면과 해당 화면의 빌드에 연결합니다. 실행 시나리오가 등록된 화면에서 프로토타입을 실행합니다.

태블릿 가로 방향의 넓은 화면에서는 정책과 AI 작업 패널이 캔버스 오른쪽에 열립니다. 세로에서 Gherkin 원문을 연 뒤 **원문 확대**를 누르면 작업 대상과 버전을 표시한 채 원문을 전체 화면에서 읽습니다. **캔버스와 함께 보기**를 누르면 캔버스와 정책 패널로 돌아옵니다. 작업 대상별로 대화와 승인 기록을 저장하고 미전송 입력과 참고 화면은 열린 탭에서 유지합니다.


## 라이선스

정책 캔버스 자체 코드는 [Apache-2.0](LICENSE)으로 배포합니다. 저작권 표기와 가져온 코드의 라이선스는 [NOTICE](NOTICE) 및 [제3자 고지](third-party/NOTICE.md)를 참조하세요.
