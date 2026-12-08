# Policy Canvas onboarding

After capturing approved local or synthetic inputs, write `policy-canvas.manifest.json` using repository-relative paths. Run `npm exec -- policy-canvas onboard --manifest policy-canvas.manifest.json` and `npm exec -- policy-canvas dev`. The import CLI validates and renders the supplied evidence.

## Inventory steps
1. Record the Git revision: `git rev-parse HEAD` is `project.commit` (40 hex). Capture from that revision.
2. List routes and states (empty, error, loading, permission) from the router/source. A state you did not reach is not a screen:
   list it under `coverage.unobserved` with the reason. Do not guess unreachable screens.
3. Capture locally or with synthetic data (PNG or WebP, ≤ 6 MB each). Never use customer or production data.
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
    "policies": ["login-policy"], "designRefs": ["token-color"] },
    { "id": "token-color", "title": "색상 토큰", "kind": "token", "notes": "...", "sources": ["tokens.json"], "gap": "토큰 미리보기 캡처 없음" }],
  "policies": [{ "id": "login-policy", "file": "policies/login.feature" }],
  "proposals": [{ "id": "login-error", "frame": "login", "title": "...", "scenario": "...", "given": "...", "when": "...", "then": "...", "evidence": ["src/login.tsx"] }],
  "coverage": { "standards": [{ "id": "wcag", "label": "...", "evidence": ["audit.md"] }], "unobserved": [{ "item": "결제 오류 상태", "reason": "재현 불가" }] } }
```
Report the CLI's gaps, unobserved items and "증거 없음" standards to the user as-is; do not fill them in.
