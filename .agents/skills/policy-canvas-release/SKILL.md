---
name: policy-canvas-release
description: Release the public @redbyzan/policy-canvas package from redbyzan/policy-canvas. Use for npm release preparation, package changes being merged into main, and Korean and English website release notes.
---

# Policy Canvas release

Apply this workflow in the Policy Canvas source repository. The distribution package is `@redbyzan/policy-canvas` and the website is `policy-canvas.reord.kr`.

## Prepare the merge

1. Check the current stable release with `npm view @redbyzan/policy-canvas dist-tags --json --prefer-online` and inspect the changes since its released source commit. Use [SemVer](https://semver.org/). Choose a patch for a compatible fix, a minor for a compatible feature, or a major for a breaking change to the public API, CLI, or supported configuration. Document any migration steps. For a maintainer-only change or website-only change, update the site or repository as needed with the existing package version.
2. For a package release, use `npm version <version> --no-git-tag-version` and commit the updated package and lockfile. Update the pinned installation examples in `README.md` and both homepage languages. Keep the scoped package spec on the homepage within the existing Cloudflare comments.
3. Add the same version and publication date to the top of [Korean release notes](../../../site/public/releases/index.html) and [English release notes](../../../site/public/en/releases/index.html). Summarize observable changes, fixes, and migration steps in both languages. Use `v<version>` for each entry's anchor and link the exact npm version and the corresponding source PR or commit.
4. Run `npm ci`, `npm run typecheck`, and `npm test`. Pack the candidate and install it in a clean project. Exercise the changed feature through its normal entry point. Check the release notes in both languages and verify the pinned npm command.

## Publish after main merges

1. Fetch `origin/main` and verify it contains the approved merge. Use a clean checkout of the merged release commit. Confirm that the version matches the lockfile and both release note entries. If the registry already has that version, verify its release evidence and continue with the outstanding website or installation checks.
2. Use the [npm publishing workflow](https://github.com/redbyzan/policy-canvas/blob/main/.github/workflows/publish-npm.yml). From the CLI run `gh workflow run publish-npm.yml --repo redbyzan/policy-canvas --ref main -f publish=true`, then watch the returned run with `gh run watch <run-id> --repo redbyzan/policy-canvas --exit-status`. GitHub Actions authenticates to npm using OIDC and publishes the tarball it tested in a clean installation. Omitting `publish=true` runs the build and tests only. For a maintainer-led release, run `npm pack --pack-destination <temporary-directory>`, validate the archive, then publish it with `npm publish <archive> --access public --registry=https://registry.npmjs.org/`. Relay any npm passkey prompt to the authorized operator and keep authentication values out of logs and artifacts.
3. Verify the exact version and `latest` tag in the public registry. For a workflow release, download the tested archive with `gh run download <run-id> --repo redbyzan/policy-canvas --name npm-package --dir <temporary-directory>`. Compare the archive's SHA-512 integrity to the public metadata and install the package by name and version in a clean project. A successful upload and a visible version record can precede a working tarball download. If the registry returns 404 immediately after upload, check again before retrying any publish.
4. Deploy the checked-in `site/public` to Cloudflare Pages with `wrangler pages deploy site/public --project-name policy-canvas --branch main`. Verify the version links and language switch on both public release note pages and the homepage's pinned install command. Report the source commit, npm version, and public notes.

## Register or verify the trusted publisher

- Register `redbyzan/policy-canvas`, `publish-npm.yml`, and the `npm-release` environment on the npm package. The GitHub environment allows deployments from `main` only. Use an npm CLI that supports `npm trust github --allow-publish` and complete the maintainer's one-time 2FA prompt.

  ```sh
  npx --yes npm@11.21.3 trust github @redbyzan/policy-canvas \
    --repository redbyzan/policy-canvas --file publish-npm.yml \
    --environment npm-release --allow-publish --registry=https://registry.npmjs.org/
  ```

- To verify the connection without uploading a package, run the workflow with `publish=true` while the version on `main` already exists on npm. Check the publish job for `npm accepted the GitHub Actions OIDC identity.` and the notice that the version is already published.
- Time a new registration for the next release. npm validates it on the first successful publish of a new version and expires it after two days without one. If it expires, remove the expired registration and recreate it before the next release. See [npm's Trusted Publisher expiry policy](https://docs.npmjs.com/trusted-publishers/#trusted-publisher-configuration-expiry).
