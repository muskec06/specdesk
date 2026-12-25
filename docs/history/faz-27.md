# faz-27: handoff notes

### faz-27/01 — done (4cefa60)

- What exists: scripts/release-fixture.mjs (database and backup written by a built release), core fixtures `release-0.2.0.sql`/`.sdbackup`, migrate/upgrade-data.test.ts (each value of each row before and after), `restoreDb` through temporary files (400 000 rows: 195 MB instead of 825 MB), PL010 as a message in every command.
- For the next step: `node scripts/release-fixture.mjs <checkout> <out dir> <version>` with DATABASE_URL and pg_dump on PATH makes the fixture of a later release; add it to `RELEASES` in the test.
- Run: `npx vitest run packages/core/src/migrate/upgrade-data.test.ts`
- Decision: the way back is the backup of before (tried with 0.2.0, in deploy.md).
- Open: 0.1.0 is covered by `scripts/e2e-release.sh` only; the file of one organisation did not exist in 0.2.0.

### faz-27/02 — done (911c85a)

- What: every timeline source gives only its newest rows (`core/data/timeline.ts`), index `audit_newest_idx` (platform schema 30), keeping list counted in one pass, prefilter for the search in personal data.
- Numbers (100 000 tickets, 500 000 history rows): activity of all tickets 246 → 9 ms, personal data 1147 → 329 ms, every other screen under 150 ms; table in docs/site/deploy.md.
- `i18n-more.ts` holds the texts of screens opened later: start bundle 260 → 254 KB of 265.
- Run: `BENCH_APP=helpdesk node scripts/bench.mjs` (nightly runs it too).

## Phase 27 — Ready for 0.3

| Step | Status | Commit |
| --- | --- | --- |
| [01-upgrade-with-data](../steps/faz-27/01-upgrade-with-data.md) | done | 4cefa60 |
| [02-speed-at-size](../steps/faz-27/02-speed-at-size.md) | done | 911c85a |
| [03-docs-and-api](../steps/faz-27/03-docs-and-api.md) | done | 1678766 |
| [04-security-and-access](../steps/faz-27/04-security-and-access.md) | done | 89f3922 |
| [05-acceptance](../steps/faz-27/05-acceptance.md) | done | b616eaf |
| [06-phase-27-close](../steps/faz-27/06-phase-27-close.md) | done | 70ba83e |

### faz-27/03 — done (1678766)

- What: 11 routes were missing in the OpenAPI description; `api-routes.test.ts` names any that is missing or dead.
- Docs: privacy.md, REST API by example (each line was run), "Since 0.2.0 in short" and "Upgrading from 0.2.0" in the changelog.
- An agent followed the tutorials with the docs alone: 18 findings, all fixed; one was a bug: the studio lost the first click after typing (`useHeldEdits`, `useKeptFocus` in studio-draft.tsx).
- Not tried by it: Docker, forms with files.

### faz-27/04 — done (89f3922)

- What: `strangers.test.ts` asks every route without a sign-in, without rights and from another organisation: nothing seen, nothing changed.
- `scripts/ui-access.mjs`: 22 screens and 3 dialogs in 4 looks with axe, the daily path by keyboard only; nightly.
- Fixed: a closed dialog gives the focus back, the print page has a `main` landmark.
- `pnpm audit --prod`: no known holes; licences by scripts/licenses.mjs.
- Open: a test by somebody outside, a real screen reader.

### faz-27/05 — done (b616eaf)

- What: a Sonnet and a Haiku subagent built `builds/training.yaml` (one page) from nothing: both 22/22 checks, 113 and 66 calls; both apps looked at in the browser. Numbers: docs/reports/2026-12-25-faz-27-acceptance.md.
- Fixed on the way: `model/say-error.ts` (forms speak plain EN/TR instead of `DV001 …`), arrows enter a list from the page, `page:home` not twice in the menu, hints for a two-link `fetch` and a linked field in a row rule.
- Text output and the API keep the codes; only screens say it differently.
- Open: messages in calendar, Gantt and file fields still show codes; wishes of both models are in the report.

### faz-27/06 — done (70ba83e)

- What: version 0.3.0 everywhere (release candidate), docs/RELEASE.md with five decisions and a recommendation each, phase report, steps of Phase 28.
- For the next step: `packages/evals/builds/training.yaml` is the measure of Phase 28: the app should need fewer hooks.
- Run: Actions → release (dry run on main); `scripts/e2e-release.sh` where Docker is.
- Decision: D-276.
- Open: the release decisions and trials outside → user.
