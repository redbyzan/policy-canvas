---
name: policy-canvas
description: Work with Policy Canvas in an existing project. Register editable HTML screens built with the project's design system, edit registered HTML, review Gherkin, verify screen or API behavior, and carry development requests through evidence and completion.
---

# Policy Canvas

Use the installed project instance and the user's selected project, screen or registered tool. Read the reference for the requested operation.

When registering a new or updated product screen, always register runnable HTML built with the project's design system in the Canvas frame for that screen. Verify section selection and editing inside Canvas before reporting the screen registered. A board capture or a prototype that opens in a separate tab is supplementary evidence.

Register the approved spacing tokens at screen level to enable editing throughout the HTML. Section overrides are optional and specify a different editable property when needed.

| Operation | Reference |
| --- | --- |
| Build and register editable HTML screens, design resources, and policy evidence | [Onboarding](references/onboarding.md) |
| Open the exact policy draft beside the chat, ask for user approval (in Canvas, MCP, or the human's own terminal with `policy-canvas approve`), and check the recorded version | [Agent review](references/agent-review.md) |
| Receive development requests, attach verification evidence, and record completion through Canvas, MCP, or the CLI | [Agent review](references/agent-review.md#receive-a-development-brief) |
| Edit registered HTML, connect policies, verify behavior, and prepare a handoff or CI check | [Policy workflow](references/policy-workflow.md) |

Keep policy IDs, source revisions and human approvals intact. Mark evidence gaps and distinguish suggestions, approvals and executions. Ask for clarification when behavior is unresolved. Record an approval only through the user's review of the exact Gherkin. Use local or synthetic evidence for capture and verification unless the user authorizes another environment. Publish or send a handoff when the user requests it.
