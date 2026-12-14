# Policy workflow

## Connect and review

1. Run `npm exec -- policy-canvas dev` from the configured project root. In the browser, select the project and the exact screen or registered tool/API.
2. Review the applicable policy ID, Gherkin text, source revision, and related design frames in the policy and screen panels. Link the existing source when it already governs the behavior.
3. For a new or changed behavior, agree on the condition, action, and observable result. Separate unresolved cases from the draft. Write concrete Gherkin without phrases such as “~수 있다”. An onboarding suggestion opens in the editor as a draft.
4. Show the exact Gherkin to the person responsible for the policy. Keep the draft pending while it is under review. Use the approval control for the revision the person reviewed and explicitly accepted.

## Verify execution

- For a screen, run its registered prototype scenario and record the actual results alongside the expected Gherkin. For a capture-only frame, verify behavior in the project's own tests or local app and record which environment you exercised.
- For a new or updated screen registration, separately verify section selection and a supported design-system edit in the in-Canvas HTML frame using [Onboarding](onboarding.md). Report registration complete only after that check passes.
- For a tool or API, select the registered operation in **도구·API**, check that its trusted verifier matches the approved feature, and use **검수 실행**. Report observed and expected results and product revision.
- Keep a failed or unrun test distinct from a passing test. A changed approval or build should be checked against the current revision before handoff.

## Edit a registered HTML screen

Open the registered screen in Canvas and select the exact element. Use **직접 수정** for appearance and layout or **AI로 수정** to continue the same draft with the project's design system. In an auto-layout group, drag a child to see the insertion point and neighboring items move. If the request originates in HTML Review Bridge, select the element in Bridge and open the imported comment on the same screen. Apply the reviewed visual change and use **적용하고 개발 요청 보기** to carry the work instruction to the outbox. A visual-only change can be sent without creating a new behavior policy.

## Handoff and CI

- Use the development-request download for the available approved policy and evidence. When the project has a verified prototype or operation, an authorized request can be sent through the configured GitHub handoff. Confirm the target repository and the approved revision.
- To send an approved screen policy to a coding agent, open **코딩 에이전트에 보내기**, verify the Gherkin and destination, and select **수신함에 보내기**. The developer's agent can open the brief with the project ID and request ID through its MCP connection to the same Canvas instance. [Agent inbox workflow](agent-review.md#receive-a-development-brief)
- For each changed scenario, map `<policy path>::<scenario name>` in `.policy-canvas/config.json` under `scenarioBindings` to an existing npm script. Use `removalBindings` for deleted policy paths. Run `npm exec -- policy-canvas check --base origin/main` with the project's comparison ref. Verify that the bound test exercises the approved behavior.
- For new screen development, save the exact policy as a `.feature` file and map its scenario, product source locations, and Cucumber step definitions in `policies/implementations.json`. Set `baseCommit` to the commit before development so Canvas can show the relevant source changes. Commit the policy, product source, step definitions, and mapping together. After the implementation is ready, run `policy-canvas complete-implementation --project <project-id> --screen <screen-id> --policy <file>` from the product checkout. Use the screen ID from the development brief or the `screen` parameter in the review link. With local Cucumber execution enabled, the user can run the linked scenario in the policy's **구현 코드** panel.
- Include the behavior tests in the product's regular pull-request CI so code-only changes still exercise the approved behavior. Run `policy-canvas check` for changed policy files.
- After implementation, report the changed files and each scenario's passed, failed, and not-run checks. For a direct HTML element edit, follow the [development request completion steps](agent-review.md#receive-a-development-brief). If the policy meaning must change, request a new review and approval before changing that behavior.
