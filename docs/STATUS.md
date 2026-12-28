# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 09-when-things-break
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-28-faz-32-ara-2.md](reports/2026-12-28-faz-32-ara-2.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31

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
| 32 | At a glance | active |
| 33 | Live values ([plan](steps/faz-33/)) | planned |

## Phase 32 — At a glance

| Step | Status | Commit |
| --- | --- | --- |
| [01-status-strip](steps/faz-32/01-status-strip.md) | done | 3338ce4 |
| [02-records-as-cards](steps/faz-32/02-records-as-cards.md) | done | 797b198 |
| [03-needs-attention](steps/faz-32/03-needs-attention.md) | done | dfe2b2d |
| [04-four-eyes](steps/faz-32/04-four-eyes.md) | done | 6bda076 |
| [05-labels-on-paper](steps/faz-32/05-labels-on-paper.md) | done | ca2bc33 |
| [06a-heat-map](steps/faz-32/06a-heat-map.md) | done | 5923a13 |
| [06b-funnel-and-scatter](steps/faz-32/06b-funnel-and-scatter.md) | done | 59f85f0 |
| [07-components-that-edit](steps/faz-32/07-components-that-edit.md) | done | b135a13 |
| [08-history-that-shows-tampering](steps/faz-32/08-history-that-shows-tampering.md) | done | 6d65d61 |
| [09-when-things-break](steps/faz-32/09-when-things-break.md) | pending | |
| [10-phase-32-close](steps/faz-32/10-phase-32-close.md) | pending | |

## Latest handoff notes

### faz-32/08 — done (6d65d61)

- What exists: core `data/audit-chain.ts` (`AUDIT_CHAIN_DDL` with `sd_core.audit_append`, `sealAudit`, `auditMisfits`, `rewriteAudit`), `sd_core.audit_heads`, platform schema 34; `tampered` on the first page of a record's `_timeline`; `specdesk db verify`; `tamperedText` in the UI
- For the next step: whoever changes rows of `sd_core.audit` in platform code goes through `rewriteAudit`; test data written by SQL needs `sealAudit(db)` afterwards
- Run: `npx vitest run packages/core/src/data/audit-chain.test.ts`
- Decision: D-325; erasing makes the chain of the record anew, one that did not fit before stays so
- Cost: 0.05 ms a save, about 3% of the smallest through the API; the upgrade takes about 15 s for 500 000 entries, `db verify` 5 s
- Open: who has all rights in the database can make every hash anew; the History panel, the `history` route and the page of people do not say it, `db verify` does; servers of the old version must be stopped before the upgrade, or their entries are reported

### faz-32/07 — done (b135a13)

- What exists: `edits` in `components/<name>.ts`, read by `editsOf` (spec `components.ts`), checked in `checkWidgets` (CM004); `widgetEdits`, `WidgetProps` in `model/components.ts`; `app/field-editor.tsx` (`FieldEditor`) on forms and record blocks; `Guarded` in `app/component-view.tsx` around every view of an app; `scaffold component --edits`; `examples/inventory/components/shelf_plan`
- For the next step: nothing of it touches the history
- Run: `npx vitest run packages/ui/src/app/field-editor.test.tsx`
- Decision: D-324; the plain field stays in list cells, bulk changes, table rows and public forms
- Also seen: a page block that throws no longer takes its page down
- Open: a component that edits in a record block has no test of its own; schema text of the views 5191 of 5195 characters

### faz-32/06b — done (59f85f0)

- What exists: `chart: funnel` (`steps`) and `chart: scatter` (`x`, `y`) on pages; `checkOwnShape` in spec; `_reached` and `_points` in `parseAggregate` and `records.aggregate`; `model/own-charts.ts` (`funnel`, `scatter`, `axisOf`), `app/funnel-chart.tsx`, `app/scatter-chart.tsx`; `chartTakes` in `model/page-editor.ts` (the studio offers only what a chart takes)
- For the next step: a chart block may have `group: ''` (scatter); ask `hasParts(b)` before using it
- Run: `npx vitest run packages/ui/src/node/own-charts.test.ts`
- Decision: D-321; pages only, not reports
- The list tests now wait for the bar of chosen rows (it loads by itself; the gate of 06a fell over it once)
- Open: a renamed state is not joined with its old name in the history; steps cannot be clicked; two dots at one place show the one drawn first; start bundle 231.8 of 232 KB

## Tried and dropped
- (none)
