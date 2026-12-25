# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 05a-take-everything-out
**Report counter:** 2 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-25-faz-26-ara.md](reports/2026-12-25-faz-26-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25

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
| 26 | Safe and private | active |

## Phase 26 — Safe and private

| Step | Status | Commit |
| --- | --- | --- |
| [01a-two-step-sign-in](steps/faz-26/01a-two-step-sign-in.md) | done | 0ff2279 |
| [01b-two-step-screens](steps/faz-26/01b-two-step-screens.md) | done | 80b2c3c |
| [02-own-sessions](steps/faz-26/02-own-sessions.md) | done | d6aa7ba |
| [03a-personal-data](steps/faz-26/03a-personal-data.md) | done | 094e97b |
| [03b-erase-personal-data](steps/faz-26/03b-erase-personal-data.md) | done | d114589 |
| [04-keeping-times](steps/faz-26/04-keeping-times.md) | done | 6591b61 |
| [05a-take-everything-out](steps/faz-26/05a-take-everything-out.md) | pending | |
| [05b-take-out-screen](steps/faz-26/05b-take-out-screen.md) | pending | |
| [06-phase-26-close](steps/faz-26/06-phase-26-close.md) | pending | |

## Latest handoff notes

### faz-26/04 — done (6591b61)

- There: `keep: { after, for, then: erase|delete, where }` (spec keep.ts `keepCutoff`, SD053), core data/keeping.ts (`createKeeping(db, model, files)` → `list(tenantId)`, `set(who, object, on, rule)`, `run(now)`; `keepingJob`, 03:10 UTC), `sd_core.keeping` (schema 28), `GET|PUT /_admin/keeping[/:object]` (PL046), ui app/keeping.tsx on Personal data, studio keep-editor.tsx, `specdesk admin keeping <app>`.
- For the next step: `purgeBatch`, `linkedFrom` in data/trash.ts; `eraser.eraseRecord(tenantId, object, id, still)`.
- Run: `npx vitest run packages/core/src/data/keeping.test.ts` (nightly also on PostgreSQL).
- Decision: D-270 (an admin turns it on; a changed rule stops). The budget of `specdesk schema` is 4430 now.
- Open: the list counts with a full scan of the object; deleted records keep an audit line without values.

### faz-26/03b — done (d114589)

- There: core data/erase.ts (`createEraser(db, model, files).erase(who, q, picked, { preview })`, `erasedValue(field, rowId)`), spec personal.ts (`personalFields`, `checkPersonalCopies` → warning SD052), `POST /_admin/personal/erase` (writes only with `again`), dialog in ui app/personal.tsx; audit action and timeline kind `erase` (schema 27); proposals are searched too; marks in packages-apps/contacts.
- For the next step: 04 can erase by record rather than by words: the inner `erase` overwrites a group only when it names the person, so it needs a way to say "all marked fields"; data/trash.ts is the model for a daily job in small parts.
- Run: `npx vitest run packages/core/src/data/erase.test.ts packages/server/src/personal.test.ts`
- Decision: D-269.
- Open: accounts are not erased (deactivated on the people screen only); a field renamed more than once keeps older history keys; emails without a record (invitations, reports) and saved filters are not searched.

### faz-26/03a — done (094e97b)

- There: `personal: true` on fields (spec, studio, reference); core data/personal.ts (`createPersonalData`: fields, find, takeOut; `personalFields`), server/personal.ts (`/_admin/personal`, `/find`, `/take-out`), ui app/personal.tsx (`/admin/personal`); marks in examples/helpdesk.
- For the next step: `find` tells where each hit is (`record`, `history`, `comments`, `messages`); `PERSONAL_AUDIT` rows name no person; files of a record: `filesOf`/`fileKey`, see data/trash.ts for all tables that hold a record's texts.
- Run: `npx vitest run packages/core/src/data/personal.test.ts packages/server/src/personal.test.ts packages/ui/src/app/personal.test.tsx`
- Decision: D-268.
- Open: proposals, notifications and emails without a record (reports, invitations) are not searched; 03b has to look at them. purchasing, inventory and quotes have no marks yet.

## Tried and dropped
- (none)
