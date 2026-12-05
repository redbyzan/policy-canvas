# 정책캔버스

정책 대화, 승인한 Gherkin 원문, 실행 가능한 제품 프레임과 개발 요청을 연결하는 독립 웹 제품입니다. 첫 시범은 이 Mac에서 실행하는 단일 PM 작업 공간과 일반 챗봇의 질문·응답 시나리오를 제공합니다.

## Mac 시범 실행

Node.js 22.13 이상, ChatGPT 구독으로 로그인한 Codex CLI 또는 데스크톱 앱, redbyzan 계정으로 로그인한 GitHub CLI, 제품 화면 소스의 읽기 권한이 필요합니다. 이 저장소는 독립 Git 저장소이며 Codex의 `unad` 로컬 프로젝트 안에 `policy-canvas/`로 둡니다.

1. 이 폴더에서 `npm ci`를 실행합니다.
2. UI 시범 기준이 된 제품 워크트리의 커밋은 `16a610199f85ee81cd6433b3b038da8c2d7f7237`입니다. 해당 워크트리의 `unad-agent`에서 `npm ci`를 실행해 원래 제품 빌드 도구를 준비합니다.
3. `npm run import:chat -- /path/to/product-worktree/unad-agent`로 커밋된 제품 카탈로그, 디자인 토큰과 기존 브라우저용 채팅 빌드를 연결합니다. 빌드 산출물은 로컬 `.local/project`에 저장합니다.
4. `npm start` 후 [로컬 정책캔버스](http://127.0.0.1:18473/)를 엽니다. 보이는 목록에서 Codex 모델을 선택합니다. 기기 설치 경로에 최신 Codex가 추가되면 새로 고침을 눌러 목록을 갱신합니다.

## PM 시범 흐름

1. 대화 입력창에서 일반 챗봇의 기존 대화에 새 질문과 최종 답변이 함께 표시되는 정책을 설명합니다.
2. 모델의 질문에 답하고 **초안 작성**을 누릅니다. 원문은 실제 Gherkin 파서로 해석하고 등록된 제품 입력창·토큰·상호작용에 연결합니다.
3. **Gherkin 원문 승인**을 누른 뒤 **프로토타입 만들고 검수**를 누릅니다.
4. 프레임의 `주간 지표 검토` 대화에서 지시된 검수 문장을 그대로 보내고 **응답 완료**를 누릅니다. 제품 화면의 마지막 두 메시지, 표시 순서, 동일 대화와 답변 완료를 확인한 뒤 검수 통과를 표시합니다.
5. **GitHub 개발 요청 보내기**를 누르면 `redbyzan/policy-canvas` 비공개 저장소에 이슈를 생성합니다. 승인 원문, 기준 커밋, 화면 명세와 검수 시각을 담습니다. 같은 승인본을 다시 보내면 기존 이슈를 사용합니다.

초안이나 제품 빌드가 변경되면 현재 정책에 대한 승인·검수 요건을 다시 확인합니다. 브라우저의 확대·축소는 가운데 캔버스의 프레임에 적용합니다.

## 로컬 시범의 범위

- 서버가 루프백 주소에 바인딩된 단일 사용자 시범입니다. 저장은 Mac의 `.local/state/`에서 이루어집니다. 분리 검수에는 `POLICY_CANVAS_STATE`와 `POLICY_CANVAS_PORT`를 지정합니다.
- 웹과 PC가 같은 Mac에서 실행됩니다. 원격 기기 등록, 호스팅, 협업 계정, Windows 커넥터, Claude 연결과 다중 시나리오는 후속 구현 범위입니다.
- 모델 호출은 Mac Codex App Server의 기존 로그인으로 실행합니다. 토큰이나 로그인 파일을 가져오지 않고 계정 종류만 확인합니다. 대화는 격리 권한 프로필과 MCP 비활성화 상태를 확인한 뒤 보내고, 프레임은 합성 계정을 사용합니다.
- 연결된 채팅 제품의 스타일, 폰트, A2UI 렌더러는 해당 프로젝트 빌드에서 가져옵니다. 이 웹 제품의 로컬 검수 결과는 네이티브 배포판의 사용자 인수 검수와 구분합니다.
- 이음오피스 공개 소스의 [실행 파일 탐색](https://github.com/pblsketch/ieumoffice/blob/be72c3a344ab4f870dd7955a51890d77b517fbc7/packages/ai-provider/src/subscription/locate.ts#L725-L822)과 [Codex 연결](https://github.com/pblsketch/ieumoffice/blob/be72c3a344ab4f870dd7955a51890d77b517fbc7/packages/ai-provider/src/codex-app-server.ts)을 참고했습니다. 프로토콜은 [Codex App Server 문서](https://learn.chatgpt.com/docs/app-server)를 따릅니다.

`npm test`로 Gherkin·카탈로그 연결과 API 승인 순서 회귀를 확인합니다.
