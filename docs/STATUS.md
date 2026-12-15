# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-10/05
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-15-faz-10-ara.md](reports/2026-12-15-faz-10-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9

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
| 10 | Spec language v2 | active |

## Phase 10 — Spec language v2

| Step | Status | Commit |
| --- | --- | --- |
| [01-report-child-rows](steps/faz-10/01-report-child-rows.md) | done | df5224b |
| [02-conditional-measures](steps/faz-10/02-conditional-measures.md) | done | ce331b6 |
| [03-link-by-key](steps/faz-10/03-link-by-key.md) | done | 6d06a8e |
| [04-menu-views-and-bounds](steps/faz-10/04-menu-views-and-bounds.md) | done | 63c1355 |
| [05-studio-packages](steps/faz-10/05-studio-packages.md) | pending | |
| [06-phase-10-e2e-and-plan](steps/faz-10/06-phase-10-e2e-and-plan.md) | pending | |

## Latest handoff notes

### 04-menu-views-and-bounds — done (63c1355)
- What exists: spec schema/model `gt`/`lt` (load.ts SD039 checks); core validate DV021/DV022, physical CHECK; server openapi exclusive bounds; views.ts menu `<object>/<view>`; ui model/views.ts navGroups (view items, unlisted object joins the group of an object linking to it); summary.ts block/menu wording.
- Next step uses: studio editors (menu-editor, object-editor) for 05.
- Run: pnpm specdesk render --text examples/inventory /
- Decision: D-136. Interim report: reports/2026-12-15-faz-10-ara.md.
- Open: llms.txt (4086/4096) had no room for the block wording; it is in `schema views` only.

### 03-link-by-key — done (6d06a8e)
- What exists: core records.ts resolveKeys() (before validateRecord in insert/update; issues DV019/DV020 in validate.ts); transition(version?: number); import.ts resolveLink also matches unique fields; cli mcp-data.ts: id may be a record name, transition without version.
- Next step uses: examples/inventory README gap list (items 6-7: menu views, exclusive bounds).
- Run: pnpm vitest run packages/cli/src/inventory.test.ts packages/server/src/app.test.ts
- Decision: D-135. Eval: packages/evals/results/2026-12-15-inventory-build.jsonl round 2 (pass, 36 calls).
- Open: MCP tools/list at 4898/4900 bytes; next tool text change needs trimming or a budget decision.

### 02-conditional-measures — done (ce331b6)
- What exists: spec/src/measure.ts (parseMeasure, parseSides; exported in index and browser); views.ts checkMeasure(report) + sides checks (VW010); core aggregate.ts Measure.where/minus, AggregateGroup.sides, AggregateQuery.sides (totals); records.aggregate FILTER / CASE / CROSS JOIN LATERAL sd_s(k, sign); ui model/report.ts labels (linked object name for a|-b, condition in default label).
- Next step uses: examples/inventory stock_balance report; links by key come next (03).
- Run: pnpm vitest run packages/core/src/data/report.test.ts packages/cli/src/inventory.test.ts
- Decision: D-134.
- Open: drill-down links drop a|-b and child-row filters; studio report editor does not offer these forms.

## Tried and dropped
- (none)
