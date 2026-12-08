## IeumOffice / GenOffice

Parts of the Codex App Server configuration and permission checks in
`lib/codex.mjs` were adapted for Policy Canvas from the open-source
IeumOffice `packages/ai-provider/src/codex-app-server.ts` at commit
`be72c3a344ab4f870dd7955a51890d77b517fbc7`.

Relevant attribution from the upstream NOTICE:

> GenOffice
>
> Copyright 2026 Mainfunc, Inc.
>
> This product includes software developed at Mainfunc, Inc.

Policy Canvas changes the implementation to use one local, ephemeral
structured policy turn with a dedicated permission profile. Apache License
2.0 is included in [ieumoffice-Apache-2.0.txt](ieumoffice-Apache-2.0.txt).

## React, React DOM, and Scheduler

The web application bundle includes React, React DOM, and Scheduler.
Their shared [MIT license and copyright notice](react-MIT.txt) is included here.

## MCP review card

The MCP review card bundle includes `@modelcontextprotocol/ext-apps`,
`@modelcontextprotocol/sdk`, Zod, and `zod-to-json-schema`.
Their [license and copyright notices](mcp-review-card-licenses.txt) are included here.
