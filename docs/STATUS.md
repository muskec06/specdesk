# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 01-room-at-the-start
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-26-faz-29-faz-sonu.md](reports/2026-12-26-faz-29-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29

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
| 30 | Living dashboards | active |

## Phase 30 — Living dashboards

| Step | Status | Commit |
| --- | --- | --- |
| [01-room-at-the-start](steps/faz-30/01-room-at-the-start.md) | pending | |
| [02a-filters-of-a-page](steps/faz-30/02a-filters-of-a-page.md) | pending | |
| [02b-page-filters-in-the-studio](steps/faz-30/02b-page-filters-in-the-studio.md) | pending | |
| [03-a-click-narrows](steps/faz-30/03-a-click-narrows.md) | pending | |
| [04-cross-table](steps/faz-30/04-cross-table.md) | pending | |
| [05-over-time](steps/faz-30/05-over-time.md) | pending | |
| [06-colours-by-rule](steps/faz-30/06-colours-by-rule.md) | pending | |
| [07-phase-30-close](steps/faz-30/07-phase-30-close.md) | pending | |

## Latest handoff notes

### faz-29/05 — done (e51a411)

- What is there: `tooFar`/`FAR_LINKS` (spec far.ts) for every path a request names; `refuseRules` (core rollups.ts) asks `checks` after a recount or a follow; `erasedHere` and the lock on the far end (copies.ts); `follow(…, erased)` hands its records to erase.ts for history and emails; `data` takes titles for ids.
- For the next step: the start is at 259.3 of 265 KB; packages by size: `node scripts/bundle-size.mjs`. `src/data/copies.test.ts` runs on PostgreSQL in the nightly.
- Run: `npx vitest run packages/core/src/data/{checks,copies,rollups}.test.ts`
- Decision: D-289, D-290 (phase 30, steps in docs/steps/faz-30).
- Open: a follow over far more than 10,000 copies is not measured; a print title does not fill `{field}`; `data` cannot delete.

### faz-29/04 — done (df4a971)

- What is there: `emailChannel(words)` (core notify.ts) with `noticeWords(model)` (cli) from `sayNotice`; SD058 warns about a `naming` two records can share; `checkDir(dir, { file })` puts errors of other files in one line; `shareModules(modules, late)` loads `@specdesk/ui` only with component views; "My work", proposals and their texts load when opened.
- For the next step: the start is at 259.3 of 265 KB; big parts still in it are `form.tsx` with comments, assignments and the table editor. A value only component views need goes into index.ts without weight for others.
- Run: `npx vitest run packages/cli/src/notice-words.test.ts packages/cli/src/mcp-write.test.ts`
- Decision: D-288. The plan of phase 30, "Living dashboards", stands in step 05.
- The keyboard walk: the phone field failed twice before 154f053 (faz-28/05) and in no nightly since; three runs here passed.
- Open: titles written in the spec or a hook have one language in emails and in the bell.

### faz-29/03c — done (c35b06a)

- What is there: list views take `group_by: status | session.course.name | -starts_at:month` (`listGroup` in spec views.ts, `parseGroupBy` in far.ts); headings with counts in table, phone cards and text form, `(continued)` over pages. A form's layout names fields over links: read-only (`farOfForm`, `loadFormFar`), new when another record is picked. The studio offers both.
- For the next step: `ListQuery.group {field, by?, desc?}`, API `_group=[-]field[:unit]`, page `groups: [{key, count, at, rows}]` (`groupedList` in core records.ts); `groupText`, `periodLabel` (now in ui model/format.ts); `ListDraft.flat` for lists without their groups.
- Run: `npx vitest run packages/ui/src/node/list-groups.test.ts`
- Decision: D-287. Ideas from PHPMaker stand in step 05 as candidates for the next phase.
- Open: a group reads and sorts all records under the filters (100 000: 0.25–0.4 s, plain list 0.02 s); a linked record the reader may not open heads its group with a short id; the start bundle is at 264.5 of 265 KB.

## Tried and dropped
- (none)
