# Review a policy with the user

1. Use `policy_canvas_find_screens` to find the project ID and exact screen ID. Pass the project ID on the second call to list its screens. Reuse the running Canvas instance for that project. If it is unavailable, check the configured origin and open the intended instance.
2. Call `policy_canvas_review` with both IDs. Show the user its `reviewUrl` and the exact Gherkin revision. In Codex Desktop, open this URL in the chat's browser panel if available. In Claude Code Desktop, attach the configured Browser preview to the same origin, then navigate to the full review URL it returns. In a terminal chat, give the user the URL. MCP Apps hosts can display a review card alongside the link.
3. Ask the user to review the prototype and Gherkin and use the approval control on the Canvas page. A screenshot-only frame supports visual inspection. Use the project's runnable prototype or local application to verify behavior.
4. Call `policy_canvas_review_status` with the **digest shown to the user**, the same project ID, and the same screen ID. Proceed with the approved change only if the tool returns `approved: true` for that digest. If it returns `pending`, keep the request open. If it returns `changed`, `stale` or `missing`, show the current review again and obtain approval for the exact revision.

The MCP tools read the local project, screen and review state. The user records approval in Policy Canvas. Use the [policy workflow](policy-workflow.md) to verify behavior and prepare a development handoff.
