# Release checklist

How a specdesk version is released (faz-14/05). The release workflow
(`.github/workflows/release.yml`) does the work, and nothing is published without a tag.

## Decided for the first public release (D-407)

| # | Decision | Taken | Where it takes effect |
| --- | --- | --- | --- |
| 1 | License | AGPL-3.0-or-later; copyright holder in NOTICE.md | `LICENSE`, every `package.json`, SPDX headers, image label |
| 2 | Image registry | GHCR, `ghcr.io/muskec06/specdesk` | `publish` in the release workflow |
| 3 | npm packages | none, the tarball only | packages are `private: true` |
| 4 | Docs hosting | GitHub Pages | `.github/workflows/docs.yml`, started by the release |
| 5 | Version | `v0.3.0`, out since 2027-01-01 | the tag; each further one waits for the maintainer's word |

Once, by the owner of the repository on GitHub (no workflow may do it):

- before the tag: **Settings → Pages → Source: GitHub Actions**, else the docs are not put online (the release is made all the
  same; afterwards run Actions → docs with the tag);
- before the tag: **Settings → Advanced Security → Private vulnerability reporting: Enable**, which SECURITY.md speaks of;
- after the first tag: look whether the package `specdesk` is public (**Package settings → Change visibility**); it cannot be made
  private again.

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
   (`packages/cli/src/release.test.ts`), and docs/site/install.md names the version. A tag without the date is refused.
4. Tag and push: `git tag v<version> && git push origin v<version>`. Or in the browser: Releases → Draft a new release →
   Choose a tag → write `v<version>` → Create new tag → target `main` → Publish; the workflow fills in text and files.
   Cloud sessions of agents may not push tags (403).
5. The workflow's `publish` job pushes the image, makes the GitHub release (the short part of the CHANGELOG section,
   `node scripts/release-notes.mjs`; the docs site, the CLI package, the SBOM) and starts the workflow that puts the docs online.
   When only `publish` failed, run that job again: every part of it can be repeated. The first push of 0.3.0 to GHCR was answered
   with `denied`, the second one went through.
6. The data of the release for the upgrade test: `node scripts/release-fixture.mjs`, with the version in `RELEASES` of
   `packages/core/src/migrate/upgrade-data.test.ts`. That of 0.3.0 was written before its tag: write it again when the platform
   schema changes before the tag.
7. Afterwards: versions stay as released until the next release is prepared; open a new
   CHANGELOG section then.

## A small release (0.3.1, 0.3.2, ...)

For what is broken, on the day it is mended. It is made from main by the steps above, and these points:

- What may go in: a fix with a test that failed before it, and additions that no existing app notices. The platform schema stays, so that
  the version before still runs on the database.
- What waits for the next 0.x: a platform schema, another meaning of something in a spec, anything a person has to do by hand. The
  exception is a hole in what people may see or do: it is closed at once, and **Upgrading from ...** says who notices it.
- `CHANGELOG.md` gets a section with its date, two sentences on who should upgrade, and that heading. The version changes in
  `packages/*/package.json`, the Dockerfile, docs/site/install.md and `packages/cli/src/index.test.ts`.
- Step 6 is not needed while the platform schema stays.
- A security fix is in the open with its first push to main: make the release the same day.

### The way back

When a small release turns out bad, start the image (or the tarball) of the version before on the same database: nothing has to be restored.
Tried with PostgreSQL: a record written by 0.3.0, then one by 0.3.1, and 0.3.0 again read both and wrote a third. Then mend it in the next small release;
a tag is never moved, as somebody may have it already. Across a platform schema only the backup leads back (`PL010`,
[Upgrading](site/deploy.md#upgrading)).

## Run the release checks locally

```bash
scripts/e2e-release.sh
```

Needs Docker and git. Behind a TLS proxy, `SPECDESK_BUILD_CA=<ca-bundle file>` adds the
bundle to both image builds.
