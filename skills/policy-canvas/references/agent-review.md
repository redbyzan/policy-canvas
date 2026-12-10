# Review a policy with the user

1. Use `policy_canvas_find_screens` to find the project ID and exact screen ID. Pass the project ID on the second call to list its screens. Reuse the running Canvas instance for that project. If it is unavailable, check the configured origin and open the intended instance.
2. Call `policy_canvas_review` with both IDs. Show the user its `reviewUrl` and the exact Gherkin revision. In Codex Desktop, open this URL in the chat's browser panel if available. In Claude Code Desktop, attach the configured Browser preview to the same origin, then navigate to the full review URL it returns. In a terminal chat, give the user the URL. MCP Apps hosts can display a review card alongside the link.
3. Ask the user to review the prototype and Gherkin. When the user explicitly requests approval of that version, call `policy_canvas_approve` with the same project ID, screen ID, and **digest shown to the user**. The MCP client displays the exact source and asks the user to confirm. The tool records the approval in Canvas after confirmation. If confirmation is unavailable, the user can use the approval control at `reviewUrl`. A screenshot-only frame supports visual inspection. Use the project's runnable prototype or local application to verify behavior.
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

Use `policy_canvas_development_requests` with the project ID to list requests in the Canvas inbox. Pass the exact request ID to retrieve the approved policy and build metadata. Verify the target repository and base commit before implementing.

For a request delivered to an existing Codex chat, call `policy_canvas_confirm_development_request` with both IDs. Wait while it returns `awaiting`. When the developer approves, retrieve the exact brief and continue only if it is still approved. A closed confirmation window leaves the request pending.


For a request generated by applying a screen element edit, use the selector, before and after values, and work instruction in the brief. After implementing and testing, add `Policy-Canvas-Request: <request ID>` as a Git commit trailer. From the product checkout that runs Canvas, use `policy-canvas complete-request --project <project ID> --request <request ID>`. Confirm that the same request shows its implementation commit in the outbox.


The browser's **개발 수신함** opens the same received brief. After verification, use **검수 자료 추가** to attach a standalone HTML report or a screenshot to the request. You can enter a path within the product checkout or select a file from the device. The inbox renders images and opens HTML reports at the local Canvas URL. Use the evidence links returned by `policy_canvas_development_requests` when discussing verification with a developer using the same instance.
