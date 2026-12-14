# Review a policy with the user

1. Use `policy_canvas_find_screens` to find the project ID and exact screen ID. Pass the project ID on the second call to list its screens. Reuse the running Canvas instance for that project. If it is unavailable, check the configured origin and open the intended instance.
2. Call `policy_canvas_review` with both IDs. Show the user its `reviewUrl` and the exact Gherkin revision. In Codex Desktop, open this URL in the chat's browser panel if available. In Claude Code Desktop, attach the configured Browser preview to the same origin, then navigate to the full review URL it returns. In a terminal chat, give the user the URL. MCP Apps hosts can display a review card alongside the link.
3. When the user explicitly approves the displayed version in chat, call `policy_canvas_approve` with the same project ID, screen ID, **digest shown to the user**, and `authorization: "explicit-user-approval"`. This records approval without a second confirmation. Use this argument only for a direct user message that approves the displayed version. Ask the user to identify the version if their reply is ambiguous. The user can also approve in the interactive MCP confirmation or at `reviewUrl`. A screenshot-only frame supports visual inspection. Use the project's runnable prototype or local application to verify behavior.
4. Call `policy_canvas_review_status` with the **digest shown to the user**, the same project ID, and the same screen ID. Proceed with the approved change only if the tool returns `approved: true` for that digest. If it returns `pending`, keep the request open. If it returns `changed`, `stale` or `missing`, show the current review again and obtain approval for the exact revision.

## Terminal approval by a human

When the user prefers a terminal, do not approve for them. Give them the commands to run in their own interactive shell (never pipe input, script a yes, or add a bypass flag):

```sh
npm exec -- policy-canvas review --project <project> --screen <screen>
npm exec -- policy-canvas approve --project <project> --screen <screen> --digest <digest> --revision <revision>
npm exec -- policy-canvas review-status --project <project> --screen <screen> --digest <digest>
```

`review` prints the title, exact Gherkin, digest, status and the revision to pass to `approve`. `approve` needs the reviewed digest **and** revision, shows the draft, and records only after the person types `approve <first 8 digest characters>`. Non-interactive stdin, cancellation, a wrong digest or revision, or a draft or workspace change before commit records nothing and exits 1. Run `review` again to retry. An exact already-approved digest exits 0 and keeps the original actor and time. On macOS and Linux, the server authenticates the request with the mode-0600 `.policy-canvas/state/cli-approval.key` created by `policy-canvas dev` and records the actor (`os:<account>`), channel `cli` and timestamp. On other platforms, use Canvas or MCP to approve. `review-status` exits 0 only when that digest is approved. MCP `policy_canvas_review_status` reads the same record. Use either to confirm before implementing.

## Standalone prototype links

Use a separate-tab prototype link for supplementary policy review. For screen registration and section editing, connect and verify the in-Canvas HTML frame using [Onboarding](onboarding.md).

A developer may register one already-running local prototype per screen in the product build's `project.json`:

```json
{
  "reviewPrototypes": [
    { "id": "settings-language", "frameId": "<screen id>", "digest": "<review.digest from policy_canvas_review>",
      "label": "<name shown to the user>", "url": "http://127.0.0.1:<port>/" }
  ]
}
```

- The URL must be plain HTTP on `127.0.0.1`, `localhost` or `[::1]` with an explicit port, and carry no credentials or fragment. Entries that break a rule, name an unknown screen, repeat an `id` or screen, or have a malformed digest are dropped; the project still loads.
- The digest comes from the MCP review result's `review.digest`. The server checks the exact current review version when the page loads and when the user opens the prototype. Re-register the new review digest when the Gherkin changes.
- Open the prototype from the Prototype tab. The Policy tab links there. The browser opens a separate tab with `noopener noreferrer`. Run the prototype on the same computer as the browser and check that the server responds before sending the link.
- Do not paste prototype links into board files or request them from the browser; registration lives only in `project.json`.

The MCP approval tool and the Canvas approval control record the same versioned approval. Use the [policy workflow](policy-workflow.md) to verify behavior and prepare a development handoff.

## Connect the agent

Start a new Codex or Claude Code session from the checkout containing the Policy Canvas MCP configuration. In Codex, run `codex mcp get policy_canvas` in that checkout to confirm the server entry. In Claude Code, check the project entry with `claude mcp get policy_canvas` and approve it from the project's Claude Code session if prompted.

The MCP launcher uses the project's configured port. For another loopback instance, set `POLICY_CANVAS_MCP_URL` before starting the session or set the server command arguments to include `mcp --url http://127.0.0.1:<port>`. If the app has no active MCP connection, give the user the review URL and open it in the browser. Refresh the URL after switching the Canvas instance. The browser review and MCP Apps card depend on the agent host's capabilities.

## Receive a development brief

When the user opens Canvas from a Codex session that should receive development requests, start it from the product checkout with `npm exec -- policy-canvas dev --codex-thread current`, or set `--codex-thread` to the intended session ID. If Canvas is already running, check its outbox for the Codex connection before telling the user that it will notify the session. The receiving `policy_canvas` MCP uses the checkout that started Canvas and the same loopback URL. If the MCP tool fails or is unavailable, use the approval URL in the queued notice to open the user-facing browser panel in the same Codex conversation. Leave approval and rejection to the developer.

Open **개발 수신함** in the browser or call `policy_canvas_development_requests` with the project ID to find the request ID. Whether Canvas sent the request automatically or the user pasted it into the conversation, call `policy_canvas_confirm_development_request` and ask the user to approve or decline the exact request. For an automatic Codex notice, pass the `handoffToken` from its approval link. After the developer approves, read the exact brief and verify the target repository and base commit. Follow [Handoff and CI](policy-workflow.md#handoff-and-ci) to verify and report the result.

Implement only inside the approved policy and the work scope in the brief. Start after the confirmation tool reports `status=approved` for the exact request. If it returns a browser approval link, ask the user to use it. If the receiving MCP cannot open an approval for a directly passed request, ask the user to select **개발 승인 검토** for that request in the Canvas outbox. After that decision, use `policy_canvas_development_requests` to check the exact request has `approvalStatus=approved`. Canvas resumes an automatically notified Codex conversation after a recorded browser or card approval. On that notice, use its local CLI command and confirm the exact request is approved and its version matches. If the policy meaning must change, stop and ask for a new review and approval. Verify the approved behavior with the project's own tests, then report what was run and what was not.

A read of an approved policy request may include an optional top-level `verificationTargets` list (outside the hashed brief): the policy file, scenario, registered test names, and the registered npm script bound to that exact policy text and scenario. Treat it as a pointer to the registered tests, not as a passing result. If it is missing, find the tests in the product checkout yourself. Screen-change requests and declined requests carry none.

For a request created from an HTML edit, use the selector, before and after values, and work instruction in the brief. Report how the actual product behaved after implementation. Attach a standalone HTML report or a PNG, JPEG, or WebP screenshot. Use only an authorized evidence file inside the product checkout when passing a path. In the browser, **검수 자료 추가** also accepts a file selected from another location on the device. Images appear in the inbox. Open HTML reports from their inbox links.

For an authorized attachment, use `policy_canvas_attach_development_evidence` with `projectId`, `requestId`, and `filePath`. For a request created from a direct HTML element edit, after committing the verified implementation with the trailer `Policy-Canvas-Request: <request ID>`, call `policy_canvas_complete_development_request` from the product checkout that runs the local instance. Reopen the exact request to confirm its implementation commit and evidence links. The browser outbox also displays the implementation commit. Completion records the associated source change. Include the test outcome in the verification evidence.

The corresponding terminal commands are

```bash
policy-canvas development-requests --project <project-id> [--request <request-id>]
policy-canvas attach-evidence --project <project-id> --request <request-id> --file reports/review.html
policy-canvas complete-request --project <project-id> --request <request-id>
```

Use `--url http://127.0.0.1:<port>` when accessing a different local instance. Keep the local approval proof in the checkout that started Canvas.
