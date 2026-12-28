# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 01-signals-in-the-spec
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-28-faz-32-faz-sonu.md](reports/2026-12-28-faz-32-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32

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
| 33 | Live values | active |

## Phase 33 — Live values

| Step | Status | Commit |
| --- | --- | --- |
| [01-signals-in-the-spec](steps/faz-33/01-signals-in-the-spec.md) | pending | |
| [02-publish-and-spread](steps/faz-33/02-publish-and-spread.md) | pending | |
| [03-follow-the-values](steps/faz-33/03-follow-the-values.md) | pending | |
| [04-values-on-pages](steps/faz-33/04-values-on-pages.md) | pending | |
| [05-hook-and-example](steps/faz-33/05-hook-and-example.md) | pending | |
| [06-measure](steps/faz-33/06-measure.md) | pending | |
| [07-phase-33-close](steps/faz-33/07-phase-33-close.md) | pending | |

## Latest handoff notes

### faz-32/10 — done (68ee5c0)

- What: eval task `open-days` with replay and two runs, acceptance run "repair shop" (evals/results/README.md), two security reviews with their fixes, report, steps of phase 33 looked over
- For the next step: 33/01 makes room first: schema text of views 5191 of 5195, studio 98.9 of 100 KB; `LISTEN` now gives its connection back once (`listenOn` in db/pg.ts)
- Run: `npx vitest run packages/evals packages/core/src/data/not-by.test.ts packages/ui/src/node/labels.test.ts`
- Decision: D-327 (`not_by` knows who took their own name out)
- Fixed from the reviews: the sweep of files asks every app of the database; a label with a long text and a PDF of many rows held up the server; a stand-in's way round `not_by`; hook errors in imports
- Open: `draft` goes by the state only; cards do not show the picture of a linked record; an integration key counts as a second person; no `statement_timeout` for questions of the API

### faz-32/09 — done (7867ade)

- What exists: core `db/faults.ts` (`ConnectionFault`, `faultOf`, `maybeKept`), `files/journal.ts` (`withFiles`, `noteGoing`, `discard`, `sweepFiles`, job `sd:files`), server `room.ts`, `AP503`, `AP507`, `/_health` with `limited`; `scripts/breaks.mjs` with eight cases, nightly job `breaks`
- For the next step: code that writes a file beside a record goes through `withFiles`; an error of the database keeps its cause, ask `faultOf`
- Run: `node scripts/breaks.mjs [case ...]` (root or sudo, about a minute)
- Decision: D-326
- Found: one broken database connection ended the whole server, since the first release
- After the nightly on GitHub (06ed71e): a new connection a full PostgreSQL refuses has no code, only words; `databaseFull` knows them, `/_health` says `database: no room`
- Open: several disks full at once and a power cut were not tried

### faz-32/08 — done (6d65d61)

- What exists: core `data/audit-chain.ts` (`AUDIT_CHAIN_DDL` with `sd_core.audit_append`, `sealAudit`, `auditMisfits`, `rewriteAudit`), `sd_core.audit_heads`, platform schema 34; `tampered` on the first page of a record's `_timeline`; `specdesk db verify`; `tamperedText` in the UI
- For the next step: whoever changes rows of `sd_core.audit` in platform code goes through `rewriteAudit`; test data written by SQL needs `sealAudit(db)` afterwards
- Run: `npx vitest run packages/core/src/data/audit-chain.test.ts`
- Decision: D-325; erasing makes the chain of the record anew, one that did not fit before stays so
- Cost: 0.05 ms a save, about 3% of the smallest through the API; the upgrade takes about 15 s for 500 000 entries, `db verify` 5 s
- Open: who has all rights in the database can make every hash anew; the History panel, the `history` route and the page of people do not say it, `db verify` does; servers of the old version must be stopped before the upgrade, or their entries are reported

## Tried and dropped
- (none)
