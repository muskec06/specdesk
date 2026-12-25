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
