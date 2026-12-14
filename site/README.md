# Policy Canvas introduction

The Korean and English pages are static and share the same CSS and JavaScript. Serve `site/public` to preview them locally.

```sh
python3 -m http.server 18652 --bind 127.0.0.1 --directory site/public
```

Deploy that directory to the existing Cloudflare Pages project. The custom domain is `policy-canvas.reord.kr`.

```sh
wrangler pages deploy site/public --project-name policy-canvas --branch main
```

The product image is a browser capture of the U NAD Agent chat sample in Policy Canvas at commit `a046316`. The sample uses synthetic messages.

The [user manual](public/manual/index.html) lives alongside the release notes. Its WebP images show the real Canvas UI using synthetic projects. When updating a walkthrough, capture the named step in the current Canvas, update its alternative text and image dimensions, and check the linked image at desktop and mobile widths.

Maintain the [Korean](public/releases/index.html) and [English](public/en/releases/index.html) release notes together. For each public npm release, add the same version and date, its user-facing changes and links to the exact package version and source changes. Use the [project release skill](../.agents/skills/policy-canvas-release/SKILL.md) for the publishing sequence.
