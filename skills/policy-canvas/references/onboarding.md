# Policy Canvas onboarding

## Register editable HTML

1. Find the project's design system and use its actual components, variants, typography, layout, and design tokens. Reuse the product's renderer where available. Build runnable HTML for the exact screen and state using local or synthetic data. Ask for the design source if the project does not identify it.
2. Add `frames[].html` to the onboarding manifest for the screen's stable ID and source revision. Bundle CSS, scripts, and supporting assets into the HTML so the frame can run offline. Include the project's design tokens in the HTML styles.
3. Open the registered HTML screen in Canvas and choose **영역 수정**. Select the element or use **상위 영역 선택** for its container. Submit a visual or text edit and compare the preview with the original in the same frame. Verify that the change applies to the intended element and follows the project's design system. Record the screen link, HTML source and revision, and the edit you verified.

An `html` entry takes the repository-relative UTF-8 file and its SHA-256. Existing `spacing` and `regions` metadata remain supported. Region rules can declare `margin-block-end`, `padding-inline`, `padding-block`, `padding-block-start`, `gap`, or `border-radius` for a unique DOM ID. A rule's baseline is a listed pixel-valued token or the number `0`. Captures are optional. For a frame without a capture, `html.width` and `html.height` specify the viewport (default 1200 × 800).

Use the built-in section picker for these HTML uploads. Existing `layout` builds can still use their configured HTML Review Bridge. A standalone `reviewPrototypes` entry supplies a separate-tab review. If the target instance cannot attach or edit the HTML, report the missing capability and mark the screen registration incomplete.

## Compose a screen in AI chat

Connect a trusted `screenCatalog` JSON file to the selected design system in `project-sources.json`. The design system's `file` supplies the project's CSS color tokens. The catalog maps them to screen roles and declares the supported layouts, spacing, and component IDs. Map the component IDs to components from that project's design system using the supported render kinds `text`, `properties`, `status`, and `disclosure`.

```json
{
  "version": 1,
  "layouts": ["stack", "columns"],
  "colors": {
    "canvas": "--pc-canvas", "surface": "--pc-paper", "border": "--pc-frame-line",
    "ink": "--pc-ink", "muted": "--pc-muted", "accent": "--pc-accent-strong"
  },
  "spacing": { "--space-3": 12, "--space-4": 16, "--space-6": 24 },
  "components": [
    { "id": "property-list", "label": "속성 목록", "kind": "properties" },
    { "id": "screen-notes", "label": "화면 안내", "kind": "text" }
  ]
}
```

In the project's AI chat, use **새 화면** or request a new screen in the conversation. Specify its purpose and the required sections. If the user requests a policy, show the pending Gherkin with the preview. Let the user confirm **캔버스에 등록**, then follow the registration link and verify that the embedded HTML supports **영역 수정**. The registration stores its own HTML artifact and leaves policy approval to the existing Gherkin review flow.

### Opt in to A2UI v1.0 screen authoring

Add `"authoringProtocol": "a2ui-1.0"` alongside `"version": 1` in the connected `screenCatalog` JSON file. Projects that omit the key use the existing screen authoring format. Adding or removing the key changes the catalog digest. Request a new preview for any pending proposal after changing the key. Previously registered screens still open from their saved HTML.

In AI chat, request a new screen or create a screen from a reference file. Canvas expects one A2UI v1.0 `createSurface` message in `screen.surface`, with catalog ID `urn:policy-canvas:screen:1`. The flat component list starts from a component with ID `root` and uses child IDs for nesting. The title, description, and optional Gherkin are stored alongside the message. [A2UI message reference](https://a2ui.org/concepts/messages/#createsurface)

Use `Column` with the `stack` layout and `Row` with `columns`. Include at least one `CanvasSection`, which uses a registered component ID and spacing token and can be edited after registration. `Text` can contain a literal string or a binding such as `{"@path":"/values/0"}` into the initial `dataModel.values` string array. Include that array even when the screen has no bindings. Canvas allows up to 40 components, four levels, eight children per container, 12 text components, six editable sections, and 12 data values.

The server renders a static HTML preview and resolves bindings once. Action handling and incremental messages are outside this authoring mode. If Canvas rejects the proposal, check the component IDs, spacing tokens, and binding indices and request a new preview. After registration, use **영역 수정** to change the section spacing. The edit is stored separately from the registered HTML and its policy reference.

## Import board evidence

For board previews and policy evidence, write `policy-canvas.manifest.json` using repository-relative paths. Run `npm exec -- policy-canvas onboard --manifest policy-canvas.manifest.json` and `npm exec -- policy-canvas dev`. The CLI validates and renders this evidence.

## Inventory steps
1. Record the Git revision: `git rev-parse HEAD` is `project.commit` (40 hex). Capture from that revision.
2. List routes and states (empty, error, loading, permission) from the router/source. A state you did not reach is not a screen:
   list it under `coverage.unobserved` with the reason. Do not guess unreachable screens.
3. Capture the HTML in the same state for board thumbnails (PNG or WebP, ≤ 6 MB each). Capture locally or with synthetic data. Never use customer or production data.
4. Keep product, design-system, token and component-variant frames distinct (`kind`: `product`, `design-system`, `token`, `component`).
5. Every frame needs `sources` (repo paths that prove it) and either `capture` (file + sha256) or `gap` (why there is no capture).
6. Link existing `.feature` / `.feature.md` files with `policies` (`id` + `file`). Keep IDs stable. For an existing UNAD `policies/registry.json`, map each relevant active entry to `registry:<id>` and the original relative file path. Keep the source unchanged. Set a screen's `designRefs` to the verified design frame IDs it uses.
7. Write `proposals` only for behavior the evidence shows. Each needs `evidence` files, one concrete Given/When/Then, and no hedged wording such as "~수 있다".
   They appear as 검토 초안 and are never approved by import.

## Manifest
```json
{ "version": 1,
  "project": { "id": "acme-web", "name": "Acme Web", "commit": "<40 hex>" },
  "frames": [{ "id": "login", "title": "로그인", "kind": "product", "device": "웹", "notes": "...",
    "sources": ["src/login.tsx"], "capture": { "file": "captures/login.png", "sha256": "<64 hex>" },
    "html": { "file": "screens/login.html", "sha256": "<64 hex>", "regions": [
      { "component": "login-panel", "selector": "#login-panel", "label": "로그인 입력",
        "property": "padding-block", "baseline": "--space-4", "spacing": { "--space-3": 12, "--space-4": 16 } }
    ] },
    "policies": ["login-policy"], "designRefs": ["token-color"] },
    { "id": "token-color", "title": "색상 토큰", "kind": "token", "notes": "...", "sources": ["tokens.json"], "gap": "토큰 미리보기 캡처 없음" }],
  "policies": [{ "id": "login-policy", "file": "policies/login.feature" }],
  "proposals": [{ "id": "login-error", "frame": "login", "title": "...", "scenario": "...", "given": "...", "when": "...", "then": "...", "evidence": ["src/login.tsx"] }],
  "coverage": { "standards": [{ "id": "wcag", "label": "...", "evidence": ["audit.md"] }], "unobserved": [{ "item": "결제 오류 상태", "reason": "재현 불가" }] } }
```
Report the CLI's gaps, unobserved items and "증거 없음" standards to the user as-is; do not fill them in.

## Declare canvas relations for Auto Arrange

Use **자동 정렬** in the workspace toolbar to arrange screens and review materials by their registered relationships. Save `canvas-relations.json` beside the project's built `project.json`.

```json
{
  "version": 1,
  "flows": [{ "title": "회의록", "steps": ["screen-start", "screen-upload", "screen-notes"] }],
  "variants": [{ "of": "screen-upload", "frames": ["screen-upload-error", "screen-upload-recovery"] }],
  "materials": [{ "for": "screen-upload", "files": ["file-0123456789abcdef0123456789abcdef"] }]
}
```

- List registered screen IDs in `flows[].steps` to place them in order from left to right. List related screen IDs under `variants` and attached file IDs under `materials`. These relationships also apply to screens outside a workflow.
- Find screen IDs in the registered build. To get an uploaded file's ID, copy the address from **크게 보기** and use the final path segment, starting with `file-`.
- After changing the file, reload the workspace and select **자동 정렬**. Canvas uses IDs that are present on the board. An item listed in multiple groups is placed once.
- Screens outside workflows go to **독립 화면** with their linked material. Unlinked files go to **연결되지 않은 자료**. Canvas saves positions per project in this browser. Drag a screen title to adjust its saved position.
