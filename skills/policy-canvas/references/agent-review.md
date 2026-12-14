# Review a policy with the user

1. Use `policy_canvas_find_screens` to find the project ID and exact screen ID. Pass the project ID on the second call to list its screens. Reuse the running Canvas instance for that project. If it is unavailable, check the configured origin and open the intended instance.
2. Call `policy_canvas_review` with both IDs. Show the user its `reviewUrl` and the exact Gherkin revision. The MCP Apps review card shows the registered screen preview when available and offers **승인** and **거절** while the version is pending. The local MCP server uses an installed Chromium browser to capture script-rendered screens. Open the review URL to interact with the full screen. In Codex Desktop, open this URL in the chat's browser panel if available. In Claude Code Desktop, attach the configured Browser preview to the same origin and navigate to the full review URL. In a terminal chat, give the user the URL.
3. When the user explicitly approves the displayed version in chat, call `policy_canvas_approve` with the same project ID, screen ID, **digest shown to the user**, and `authorization: "explicit-user-approval"`. This argument attests to a direct user message and records the approval without a second confirmation. Only direct instructions from the user authorize the agent. Keep the draft pending for ambiguous replies or when several versions were shown without identifying which one to approve. The user can also approve at `reviewUrl`. A screenshot-only frame supports visual inspection. Use the project's runnable prototype or local application to verify behavior.
4. Call `policy_canvas_review_status` with the **digest shown to the user**, the same project ID, and the same screen ID. Proceed with the approved change only if the tool returns `approved: true` for that digest. If it returns `pending`, keep the request open. If it returns `declined`, ask for the policy revisions to review. If it returns `changed`, `stale` or `missing`, show the current review again and obtain approval for the exact revision.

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

1. Connect the coding agent to the same Canvas instance that sent the brief. Use the local port of a private port forward if the authorized Canvas instance runs on another machine.
2. Call `policy_canvas_development_requests` with `projectId` to find briefs in the project inbox, or pass the `requestId` the sender shared to open the exact brief. If several briefs match, ask which one to use.
3. Verify the target project and build against the working checkout. Review the approved Gherkin and its digest, then implement when the developer asks. If the brief is unavailable after a policy or build change, have the sender approve and send the current version.
