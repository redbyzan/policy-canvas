# Policy Canvas

[한국어](README.md) · **English**

Policy Canvas is a standalone web workspace that connects Gherkin policies, their approved revisions, and interactive product previews. The first pilot supports a single product manager on a Mac and includes a question-and-answer scenario for a chatbot.

## Install in a project

A developer connects Policy Canvas to the product repository. A PM uses the browser to select a screen, write and review its policy, approve the Gherkin, and download a development request.

Use Node.js 22.13 or later. To connect U NAD Agent for the first time, generate a screen build using the import step in [Run the Mac pilot](#run-the-mac-pilot). Copy the build into the product repository and run these commands from its root.

```sh
npm install --save-dev --save-exact @redbyzan/policy-canvas@0.1.0
npm exec -- policy-canvas init --project-build .policy-canvas/build --port 18479
npm exec -- policy-canvas dev
```

Open the local address in a browser on the machine running Policy Canvas. Open the policy tab, review the Gherkin source, approve that revision, and download the development request. The download includes the approved text, its fingerprint, the screen ID, the build commit, and prototype details. Copy the download's `gherkin` value into the project's policy file and review it in the implementation PR. Local discussions and approvals are stored under `.policy-canvas/state/`.

### Connect policy checks to CI

In `.policy-canvas/config.json`, use `scenarioBindings` to map each policy file and scenario name, joined by `::`, to an existing npm script in the product repository. Match the scenario name in the actual Gherkin file, including its language.

```json
{
  "scenarioBindings": {
    "policies/chat/conversation.feature::Show the question before the reply in the same conversation": "test:chat-reply-order"
  },
  "removalBindings": {}
}
```

In CI, fetch the comparison branch and run `npm exec -- policy-canvas check --base origin/main`. The check parses changed policies and passes their paths and scenario names to the bound scripts. For policy deletions, map the deleted path to a verification script in `removalBindings`. CI uses the project's tests to verify Gherkin behavior and runs without a model connection.

The product team manages screen builds and local workspace state. The optional HTML Review Bridge integration requires a separately built bundle that you have permission to use.

## Run the Mac pilot

Use Node.js 22.13 or later, a Codex CLI or desktop session signed in with a ChatGPT subscription, and read access to the product's screen source. Check out this repository to run from source.

1. Run `npm ci` in the Policy Canvas checkout.
2. Use the product worktree at commit `16a610199f85ee81cd6433b3b038da8c2d7f7237` for the original UI pilot. Run `npm ci` in its `unad-agent` directory to prepare the product build tooling.
3. Run `npm run import:chat -- /path/to/product-worktree/unad-agent` from Policy Canvas. The import writes the catalog, design tokens, and screen build to `.local/project`.
4. Run `npm run build`, then `npm start`, and open [the local canvas](http://127.0.0.1:18473/). Select a screen on the canvas or in the screen list. Drag empty space to pan. On a desktop, drag a frame title to move that frame.

On a tablet, the first screen opens at a readable size. Use the previous and next controls or the screen list to navigate. Open the properties panel for the selected screen's details, policy, and AI conversation.

## Connect projects

Use the project selector to switch between Policy Canvas and U NAD Agent. The browser remembers the last selected screen in each project. The repository link opens the project's development-request destination. Approvals, drafts, conversations, and verification results are saved per project.

Create an entry from the project list. In project settings, review and update the screen build source and commit, the design system source and version, and the target GitHub repository. Approval history retains the earlier Gherkin and its build commit when a screen build changes. The server saves these choices as `project-settings.json` in the workspace state directory.

Existing U NAD Agent installations use `POLICY_CANVAS_PROJECT` and `POLICY_CANVAS_STATE`. The server also reads the Mac pilot's `.local/projects.json`. Set `POLICY_CANVAS_PROJECTS` to use a separate registry. Each entry has a unique ID, a name, a GitHub repository, and a verified build directory. Resolve relative directories from the registry's location.

```json
[
  {
    "id": "policy-canvas",
    "name": "Policy Canvas",
    "repository": "redbyzan/policy-canvas",
    "directory": "canvas-project"
  }
]
```

To add Policy Canvas itself, run `npm run import:canvas -- <existing canvas.html> <new directory> <captured product commit> <canvas PNG> <review panel PNG>` and point the registry at the output directory. The imported screens link to the [approved project connection policy](policies/projects/connection.feature). Each additional project's workspace is saved as `projects/<id>/workspace.json` under the state directory.

### Register selectable screen builds and design systems

Add entries to `.local/project-sources.json` on the Mac and restart the server. Set `POLICY_CANVAS_SOURCES` to use a different file. Resolve relative `directory` and `file` values from that registry. Set `projectId` to limit visibility to one project and `defaultFor` to choose the initial connection.

```json
{
  "builds": [
    { "id": "canvas-next", "label": "Next screen build", "source": "Policy Canvas capture", "directory": "canvas-next", "projectId": "policy-canvas" }
  ],
  "designSystems": [
    { "id": "canvas-design-v1", "label": "Policy Canvas design system", "source": "Product DESIGN.md", "version": "1.0.0", "file": "DESIGN.md", "projectId": "policy-canvas", "editContract": "design-edit.json" }
  ]
}
```

Register local screen builds from a known source and the source file for each design system. Project settings save the selected IDs, version, and target repository. [Issue #2](https://github.com/redbyzan/policy-canvas/issues/2) tracks GitHub issue integration. Run `npm test` to verify the [project settings acceptance criteria](policies/projects/settings.feature).

### Send an approved policy to the product issue tracker

Run `policy-canvas dev` on the PM's machine. Under the same OS account, use `gh auth login --hostname github.com` with an account that has Contents and Issues write permissions in the target private repository. Policy Canvas uses the local GitHub CLI authentication.

The product build's `project.json` must declare `"offlineHandoff": {"frameId":"layout"}`. That frame's `chat.html` must be a self-contained prototype that works without authentication or external requests. Include its scripts, styles, and images in the HTML. The chat pilot import generates this contract.

1. Write and approve the Gherkin source in the policy tab.
2. Open prototype review, run the approved scenario, and record what happened.
3. Open the development request, confirm the repository, policy, and files, and send it.
4. The developer opens the resulting issue and retrieves the commit-pinned `policy.feature`, `prototype.html`, and `manifest.json`. Open the HTML in a browser to run the approved scenario.

The artifacts live on a request branch in the connected private repository. When issue creation has an uncertain result, Policy Canvas looks for the existing issue. Keep the request branch so the same commit remains reachable from another machine.

### Edit screens with the project's design system

Register the project's edit contract with `editContract`, or use `file` to point directly at the design system's structured JSON. Before a separate design system is selected, Policy Canvas uses `designEdit` from the imported `project.json`. Existing Markdown design-system documents remain readable. Screen edits use the registered components and allowed changes declared in the edit contract.

```json
{
  "frameId": "layout",
  "component": "unad_chat_composer",
  "domId": "composer",
  "label": "Message composer",
  "property": "margin-block-end",
  "baseline": "--space-5",
  "spacing": { "--space-3": 12, "--space-4": 16, "--space-5": 20 }
}
```

Use product catalog IDs for shared components. Register other regions using their frame ID, edit rule ID, HTML selector, property, and baseline. The [U NAD chat region rules](pilot/unad-chat-design-regions.json) include the header and conversation list. A region may inherit the default tokens from the contract. Use the number `0` for a zero baseline.

The server checks model-selected tokens against the project's allowlist. The preview verifies that the selector identifies a single element and that the current token and property match the baseline. Save project settings after updating the edit contract. Each proposal is tied to the source build and the applicable design rule.

## Write tool and API policies without a screen

In the project's tools and API tab, draft Gherkin for a registered operation, review the source and expected contract, and approve it. Run verification to see the actual response beside the expected contract. After a pass, send the approved source, contract, result, and fingerprints to the private GitHub repository. Policy Canvas reruns the same verifier before sending to check the product revision and response. Repeated requests for the same approval and repository link to the existing issue.

Register operations in the installed project's `.policy-canvas/operations.local.json`, or set `POLICY_CANVAS_OPERATION_REGISTRY` when running from source. The browser lists only the operations registered for that project. The approved Gherkin must match the registry's `feature` text exactly to run verification. When a policy changes, update the verifier and the registry text.

```json
{
  "unad-agent": [{
    "id": "health",
    "policyId": "example.health",
    "title": "Read service health",
    "protocol": "http",
    "operation": "GET /healthz",
    "directory": "/absolute/path/to/developer-checkout",
    "script": "policy:probe:health",
    "feature": "Feature: Health\n  Scenario: Read status\n    Then the service is healthy\n",
    "expected": { "status": 200 }
  }]
}
```

Point the local registry at trusted npm scripts in the product checkout. Use synthetic authentication and return only shareable observations. The verifier writes one JSON object to standard output, for example `{ "revision": "<40-character Git SHA>", "observed": { "status": 200 } }`. Browser input stays out of script arguments and authentication. For an existing installation, add `operations.local.json` to `.policy-canvas/.gitignore`.

## Review a screen policy

1. Select a screen on the canvas or in the screen list. The right panel shows its linked policies and runnable scenarios. On a tablet, open screen review first.
2. Open the policy to read its Gherkin source, or open the prototype and run a scenario. Use the scenario's policy link to see the governing source. For an unlinked screen, connect an existing policy or create a draft. Each link records the source revision.
3. To revise a linked policy, start a conversation using its source. Agree on conditions, actions, and outcomes, then ask Codex to draft the Gherkin. Draft review presents the diff, the full source, and a screen preview. Return to the conversation to request changes with your unsent input preserved.
4. Open the full source and approve that revision. The server confirms that the reviewed text and target screen still match the current draft. The previous approval stays available while you review a new draft.
5. When an approved revision has a runnable scenario, start a prototype review. Send the verification message, confirm that the question and final answer appeared in the same conversation, and save the result.

AI conversations stay on the selected work target. Selecting another screen during a conversation lets you add it as a reference or switch the work target. The ordinary review panel follows the selected screen. A draft or build change requires reviewing the current policy and its verification requirements again.

### PM review prototype

In the local server with the shared chatbot layout installed, open `/p/unad-agent/?screen=layout&review=pm`. Run the scenario and send a message to confirm the user bubble appears before the answer in the same conversation. Open the [review policy](pilot/pm-review.feature) from the Gherkin control. The alternate run covers a synthetic response that fails to complete.

The comparison view runs the original and the 12px spacing proposal in the same preview. Results in this view apply only to the current run.

### Select screen regions with HTML Review Bridge

Select an HTML region in the shared chat frame to open an anchored note. Linked regions show the property governed by their edit rule. Submit an edit request to see the proposal on the canvas and the request and response in the AI panel. Use the same note to ask a question about that region.

The local pilot builds HTML Review Bridge from a separate checkout. Policy Canvas calls the upstream `buildElementAnchor` and `inferSectionFromElement` functions to identify a region.

```sh
bridge_dir=/path/to/local/html-review-bridge
bundle_file=/path/to/local/review-bridge.bundle.js
git clone https://github.com/roydude/html-review-bridge.git "$bridge_dir"
git -C "$bridge_dir" checkout --detach 9e124179d6c563b1d683149d5d3ad4556955b545
./node_modules/.bin/tsc -p "$bridge_dir/packages/core/tsconfig.json"
./node_modules/.bin/esbuild lib/review-bridge-client.mjs --bundle --format=iife --platform=browser \
  "--alias:@html-review-bridge/core=$bridge_dir/packages/core/dist/index.js" "--outfile=$bundle_file"
POLICY_CANVAS_REVIEW_BRIDGE_BUNDLE="$bundle_file" npm start
```

Open the same local canvas with `?screen=layout&review=pm` to review the actual HTML regions.

### Prototype a design change

Open AI screen editing for the shared chat layout and select the message composer. In the AI conversation, ask to reduce the outside spacing below the composer to 8px. When the selected model returns a registered spacing token, the canvas renders it in the same interactive frame.

Compare the proposal with the original. Apply the proposal to save it for this screen build, discard it to return to the previous state, or restore the original spacing. Use the policy tab to review Gherkin when a behavior changes. Open the saved AI proposal in the prototype tab to run it again, and select a region if the screen has several proposals.

### Send messages in the AI conversation

The tab shows the screen linked to the conversation. Choose or refresh the model from the composer. On a tablet in landscape, the conversation panel starts at 320px. Drag its divider to resize it, or use the arrow keys when the divider has focus. Home restores the minimum width. The browser remembers the width and preserves your scroll position as the panel resizes. On narrow screens, the conversation panel fills the workspace.

Sending puts the question bubble into the current conversation and displays response progress. The same control stops an in-progress run. A stopped request stays out of conversation history and returns to the composer. A completed answer follows the question in the same conversation. When you are reading earlier messages, a new answer preserves your position and offers a control to jump to the latest answer. Errors restore the draft. If you already started another draft while waiting, the draft stays in place and the stopped or failed message is shown separately.

On desktop, hover over an answer or focus its copy button to show the button and response time at the lower left. On touch screens, the controls appear below the answer. Sent messages show the copy button and time at the lower right. Older messages without timestamps show only the copy button.

Use **+** in the composer to attach up to four files with a combined limit of 8 MB. Select a file name to preview it before or after sending. Use **×** to remove an unsent attachment. The project keeps previews with its conversation. The model can read PNG, JPG, and WebP images and extracted document text. For PDFs, preview uses `pdftotext` and reads the first 20 pages. DOCX and XLSX extraction uses `python3` on the Mac.

### Use a suggested follow-up

A new policy conversation offers a starter prompt for its screen. After a response, Codex can suggest a one-line follow-up based on the same conversation. The suggestion appears in the empty, two-line composer, with the keyboard shortcut at its end. Use Tab or the right arrow on desktop. Mobile and tablet also support Space. The accepted text is editable before you send it.

## Read-only React review pilot

Run `npm ci && npm run typecheck && npm run build`, then start with `npm start`. Open the [mobile AI FDE review pilot](http://127.0.0.1:18473/review-pilot?screen=agent-phone-thread-fde) to read the selected screen's approval details and Gherkin. The prior approved source remains visible during draft review.

The pilot reads `GET /api/review-pilot?screen=<frame-id>` from the same origin. Return to the canvas to edit or approve the selected screen. If you only use the standard canvas at `/`, build the API with `npm run build --workspace @policy-canvas/api`.

The npm workspaces share one lockfile. `apps/web` contains React, `apps/api` contains the Express and TypeScript server, and `packages/contracts` defines the shared review response. Both `npm start` and `node server.mjs` run the compiled API. The API serves the HTML and endpoints on the existing port. The device gateway runs separately.

## Cache repeated builds

Use `npm run build:cached` when iterating on the API and web workspaces. Turborepo caches their `dist` directories locally. Changes to the shared contract affect both builds. Type declaration changes and Vite environment changes invalidate the builds that use them.

Use `npm run build` for a release build. `npm test` recompiles the API before exercising authentication, persistence, and approval regressions.

## Local pilot scope

- The server binds to loopback for a single user. State lives in `.local/state/`. Use `POLICY_CANVAS_STATE` and `POLICY_CANVAS_PORT` for an isolated test.
- Policy files and model execution stay on the Mac. Shared accounts, Windows connectors, Claude integration, and broader scenario coverage are outside the pilot.
- Model calls use the existing Codex App Server login. The application reads the account type without importing login files or tokens. It checks the permission profile and that MCP is disabled before sending each request. Preview frames use synthetic accounts.
- Connected chat screens inherit the styles, fonts, and A2UI renderer from the product build. Native release acceptance requires verification in the installed product.
- The implementation references IeumOffice's [executable discovery](https://github.com/pblsketch/ieumoffice/blob/be72c3a344ab4f870dd7955a51890d77b517fbc7/packages/ai-provider/src/subscription/locate.ts#L725-L822) and [Codex connection](https://github.com/pblsketch/ieumoffice/blob/be72c3a344ab4f870dd7955a51890d77b517fbc7/packages/ai-provider/src/codex-app-server.ts). It uses the [Codex App Server protocol](https://learn.chatgpt.com/docs/app-server).

## Connect a device

The pilot's HTTPS address is [canvas.reord.kr](https://canvas.reord.kr/). A Cloudflare Tunnel routes to a gateway on the Mac. On the registered Galaxy Tab, turn on Tailscale and use Chrome to open the pairing address. The gateway exchanges a one-time code for an HTTPS session. In a new browser, use **Connect device** on the introduction page. Use **English** or **한국어** in the header to select the language for pairing instructions and status.

`scripts/device-gateway.mjs` binds the pairing endpoint to the configured Tailnet IP. The audit records the device category and browser family after an approved connection renders the canvas. The signing key and state files stay on the Mac. Run `npm test` to verify the Gherkin and catalog connections, plus API approval order.

## Import all U NAD Agent screens

Capture the product frames from a pinned commit on the agent's `main` branch. Desktop frames use the chat renderer. Mobile frames use the product's PWA shell and A2UI renderer. The captures use synthetic user and business inputs and block requests to external sites and production data.

Run `npm ci` from the product worktree. With Chrome, `cwebp`, and `playwright-core` available, import into a new directory.

```sh
POLICY_CANVAS_PLAYWRIGHT=/path/to/playwright-core \
npm run import:agent -- /path/to/main/unad-agent /path/to/chat-policy/unad-agent /path/to/new-agent-screens
```

Install the output under `.local/project/agent-screens/` and restart the server. Each screen shows its product commit and capture size. Existing chat approvals and verification results remain tied to their original chat build.

The canvas loads the selected screen first, followed by frames in view. Use the reload control or open the [image-only screen list](https://canvas.reord.kr/screens) to recover if images fail to load. Filter the list by category or missing policy. Linked policies show the approved chat Gherkin and active policy registry entries. Open the repository source to see the scenario and its supporting evidence. The shared screen inventory excludes OS-native windows, external sites, and customer-specific embedded content.

Use the frame's policy action to review a linked source, create a policy, or resume a draft. Enter conditions, actions, and expected outcomes directly or draft them with AI. An approval is tied to the selected screen and its build. Screens with a registered scenario also open a runnable prototype.

On wide tablet layouts, the policy and AI panels open beside the canvas. In portrait, open the Gherkin and use the expand control to read the source full-screen with its target and version visible. Return to the split view to see the canvas alongside it. Conversations and approvals are saved per work target. The open tab retains unsent drafts and reference screens.

## License

Policy Canvas is distributed under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE) and the [third-party notices](third-party/NOTICE.md) for copyright and attribution details.
