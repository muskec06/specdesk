# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** the tag of 05-release-0-3, once the user says so (docs/RELEASE.md, from step 3); until then 02-rules-from-afar
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2027-01-01-faz-45-faz-sonu.md](reports/2027-01-01-faz-45-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45

## Phases

| Phase | Name | Status |
| --- | --- | --- |
| 0 | Foundation (toolchain, spec v0, validator) | done |
| 1 | Data layer (spec → schema, CRUD) | done |
| 2 | API and authorization | done |
| 3 | UI core (shell, list, form) | done |
| 4 | View language (kanban, master-detail, dashboard, custom page) | done |
| 5 | Business logic (hooks, workflow, computed fields) | done |
| 6 | Agent tooling (MCP, scaffold, eval) | done |
| 7 | Low-code studio | done |
| 8 | Reports, print, files, i18n | done |
| 9 | Productization (Docker, docs, demo, packages) | done |
| 10 | Spec language v2 | done |
| 11 | Integrations | done |
| 12 | UI flexibility | done |
| 13 | Production hardening | done |
| 14 | Release 0.2 | done |
| 15 | Collaboration | done |
| 16 | Search and views | done |
| 17 | Third reference app | done |
| 18 | Mobile | done |
| 19 | Studio | done |
| 20 | People and daily use | done |
| 21 | Everyday records | done |
| 22 | Time and structure | done |
| 23 | Money and routine | done |
| 24 | Deadlines and approvals | done |
| 25 | Moving in | done |
| 26 | Safe and private | done |
| 27 | Ready for 0.3 | done |
| 28 | Fewer hooks | done |
| 29 | Values that stay right | done |
| 30 | Living dashboards | done |
| 31 | From what is there | done |
| 32 | At a glance | done |
| 33 | Live values | done |
| 34 | Rounded off | done |
| 35 | In real hands | done |
| 36 | The first hour | done |
| 37 | To the last mile | done |
| 38 | Sure by itself | done |
| 39 | Told in time | done |
| 40 | Less code for the usual | done |
| 41 | To be relied on | done |
| 42 | What the clinic missed | done |
| 43 | Moving in and moving on | done |
| 44 | Work taken over halfway | done |
| 45 | What belongs together | done |
| 46 | Nothing taken for what it is not | active |

## Phase 46 — Nothing taken for what it is not

| Step | Status | Commit |
| --- | --- | --- |
| [01-what-was-replaced](steps/faz-46/01-what-was-replaced.md) | done | 6aaab68 |
| [02-rules-from-afar](steps/faz-46/02-rules-from-afar.md) | pending | |
| [03-nothing-left-out-in-silence](steps/faz-46/03-nothing-left-out-in-silence.md) | done | 453e148 |
| [04-words-at-the-limit](steps/faz-46/04-words-at-the-limit.md) | done | bf87686 |
| [05-release-0-3](steps/faz-46/05-release-0-3.md) | half: ready, the tag waits for the user | 349ed00 |
| [06-phase-46-close](steps/faz-46/06-phase-46-close.md) | pending | |

## Latest handoff notes

### 05-release-0-3 — half (349ed00)
- What exists: `publish` of release.yml (image to GHCR, then the release, then docs.yml for Pages), `scripts/release-notes.mjs`, issue forms, SECURITY.md, the data of 0.3.0 in `RELEASES` (upgrade-data.test.ts).
- For the next step: `behindSpec` (cli/src/acting-user.ts) names the first thing missing.
- Run: `node scripts/release-notes.mjs 0.3.0 https://github.com/muskec06/specdesk`
- Decision: D-407.
- Open: two switches on GitHub only the owner has (Pages, private vulnerability reports; docs/RELEASE.md).
- Remaining: the tag (approved by the user; the session may not push tags, so the user makes it in the browser), a look whether the package is public, the docs online.

### 03-nothing-left-out-in-silence — done (453e148)
- What exists: `ImportResult.differs` (core/src/data/import.ts, shown by `formatImport` and the import dialog), `--leave` (cli/src/data.ts), `behindSpec` (cli/src/acting-user.ts), `unopened` in `csvText` (export.ts).
- For the next step: nothing.
- Run: `npx vitest run --project node packages/core/src/data/import-differs.test.ts packages/cli/src/data-behind.test.ts`
- Open: links to users go out as ids in every export.

### 04-words-at-the-limit — done (bf87686)
- What exists: `refuseOwnLimit` (core/src/data/record-save.ts) with `limitWords` (rollups.ts): DV028 before the database refuses; `DAY` (ui/src/model/format.ts).
- For the next step: nothing.
- Run: `npx vitest run --project node packages/core/src/data/checks.test.ts`
- Open: a deleted or restored record still gets DA013 when a count breaks a limit, now without the name of the rule.

## Tried and dropped
- (none)
