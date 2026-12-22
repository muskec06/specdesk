# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 02-leftovers
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-22-faz-17-faz-sonu.md](reports/2026-12-22-faz-17-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17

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
| 18 | Mobile | active |

## Phase 18 — Mobile

| Step | Status | Commit |
| --- | --- | --- |
| [01-report-measures](steps/faz-18/01-report-measures.md) | done | 30e41f7 |
| [02a-leftovers](steps/faz-18/02a-leftovers.md) | pending | |
| [02b-search-speed](steps/faz-18/02b-search-speed.md) | pending | |
| [03-phone-layout](steps/faz-18/03-phone-layout.md) | pending | |
| [04-installable](steps/faz-18/04-installable.md) | pending | |
| [05-offline-reading](steps/faz-18/05-offline-reading.md) | pending | |
| [06-phase-18-close](steps/faz-18/06-phase-18-close.md) | pending | |

## Latest handoff notes

### faz-18/01-report-measures — done (30e41f7)
- Has: spec measure.ts `share where <f>[ of <f>]` (MeasureParts `of`), expr.ts `hours_between(a, b)`; core aggregate.ts/report.ts/records.ts share in SQL; ui model/report.ts `SHARE_FIELD`, format.ts `percentText`, view-editor.tsx edits measures with conditions as text; helpdesk `in_time`, `resolve_hours` computed, hook `measure_resolution` gone
- Next step uses: core records.ts `beforeSave`/`checkLinks` (DV013), hooks/records.ts `hookRecords`, cli mcp-write.ts `dropObjectRefs`, scripts/bench.mjs
- Run: `npx vitest run packages/spec/src/measure.test.ts packages/core/src/data/report.test.ts packages/ui/src/app/report.test.tsx`
- Decision: D-200; `schema views` budget +40 bytes
- Open: search p95 rose because of slower runners, not code (A/B on one machine: equal), but the nightly bench failed once at 201 ms → 18/02

### faz-17/06-phase-17-close — done (ba15dd7)
- Has: report docs/reports/2026-12-22-faz-17-faz-sonu.md; steps docs/steps/faz-18/01–06; Phase 17 table in docs/history/faz-17.md; nightly green on 8a6619a
- Next step uses: spec measure.ts `parseMeasure`, expr.ts, the core aggregate, examples/helpdesk (`resolved_in_time`, `resolve_hours`)
- Run: `npx vitest run packages/cli/src/helpdesk.test.ts`
- Decision: D-199 (Phase 18 = mobile; offline reading is opt-in per app)
- Open: release decisions (docs/RELEASE.md) still with the user; search p95 rose in the nightly

### faz-17/05-small-models — done (ba7769e)
- Has: clearer answers for agents: spec load.ts (view file without `views`, `object` beside `extend`), issues.ts `SHAPE_HINTS`, mcp-write.ts `unusable` note, scaffold.ts lenient compact fields; llms.txt shows view and menu files (4078 of 4096 bytes)
- Results: Haiku subagent, six tasks: 53 calls and 6/6 before, 42 and 6/6 after (5/6 in between), one run per cell; packages/evals/results/README.md
- Next step uses: results README and docs/reports/2026-12-22-faz-17-ara-2.md for the phase report
- Run: `npx vitest run packages/spec packages/cli/src/mcp-write.test.ts`
- Open: hook-rule and studio-extend did not get cheaper; the sample `note` still costs one call and one SD036; the last compact-field fix is not measured

## Tried and dropped
- (none)
