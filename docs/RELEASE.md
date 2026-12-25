# Release checklist

How a specdesk version is released (faz-14/05). The release workflow
(`.github/workflows/release.yml`) does the work; the decisions below are the maintainer's,
and nothing is published until they are made.

## Decisions before the first public release

Everything else is ready: 0.3.0 waits for these five answers and a tag. The recommendation is what
needs the least and can be widened later.

| # | Decision | Options | Recommended | Where it takes effect |
| --- | --- | --- | --- | --- |
| 1 | License | AGPL-3.0-or-later as now (D-007), or another; copyright holder in NOTICE.md | as now | `LICENSE`, every `package.json`, SPDX headers, image label |
| 2 | Image registry | GHCR (`ghcr.io/<owner>/specdesk`), Docker Hub, or none | GHCR: no new account | repository variable `PUBLISH_IMAGE=true` turns the GHCR push on |
| 3 | npm packages | publish `@specdesk/*` (needs an npm org and token) or ship the tarball only | the tarball only | not in the workflow yet; packages are `private: true` |
| 4 | Docs hosting | GitHub Pages, another static host, or the tarball in the release only | GitHub Pages, once the repository is public | `docs-site.tar.gz` is built; no deploy step yet |
| 5 | Version and date | `v0.3.0` now, or another number (0.2.0 was a candidate and is skipped) | `v0.3.0` | the tag; the CHANGELOG heading loses "release candidate" |

Good to have before many people use it, none of them blocks the tag: a security test by somebody outside,
a day of work on a real phone with an authenticator app, a real mail provider, a real screen reader, and
an answer whether public forms get a captcha (an outside service).

## Every release

1. `pnpm check` and `pnpm test` are clean on main; the nightly run is green.
2. The latest release dry run on main is green (Actions → release; run it by hand otherwise).
   It builds and tests, checks the version against `CHANGELOG.md`, builds the docs site and
   the image (version, revision and source labels; SBOM at `/opt/specdesk/sbom.cdx.json`),
   extracts the SBOM and the CLI package (`specdesk-cli-<v>-linux-x64.tar.gz`, Node 22),
   and runs `scripts/e2e-release.sh`: the 0.1.0 compose example with data, upgraded by the
   quick start of a fresh clone, then the quick start from nothing.
3. In `CHANGELOG.md`, replace `— release candidate (not tagged yet)` with `— <YYYY-MM-DD>`;
   versions in `packages/*/package.json` and `ARG VERSION` in the Dockerfile already match
   (`packages/cli/src/release.test.ts`).
4. Tag and push: `git tag v<version> && git push origin v<version>`.
5. The workflow's `publish` job makes the GitHub release with the CHANGELOG section, the docs
   site, the CLI package and the SBOM; it pushes the image only when `PUBLISH_IMAGE` is `true`.
6. Keep the data of the release for the upgrade test: `node scripts/release-fixture.mjs`, then add the version
   to `RELEASES` in `packages/core/src/migrate/upgrade-data.test.ts`.
7. Afterwards: versions stay as released until the next release is prepared; open a new
   CHANGELOG section then.

## Run the release checks locally

```bash
scripts/e2e-release.sh
```

Needs Docker and git. Behind a TLS proxy, `SPECDESK_BUILD_CA=<ca-bundle file>` adds the
bundle to both image builds.
