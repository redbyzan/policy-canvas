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
