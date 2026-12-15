# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-10/03
**Report counter:** 2 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-15-faz-9-faz-sonu.md](reports/2026-12-15-faz-9-faz-sonu.md)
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
| [03-link-by-key](steps/faz-10/03-link-by-key.md) | pending | |
| [04-menu-views-and-bounds](steps/faz-10/04-menu-views-and-bounds.md) | pending | |
| [05-studio-packages](steps/faz-10/05-studio-packages.md) | pending | |
| [06-phase-10-e2e-and-plan](steps/faz-10/06-phase-10-e2e-and-plan.md) | pending | |

## Latest handoff notes

### 02-conditional-measures — done (ce331b6)
- What exists: spec/src/measure.ts (parseMeasure, parseSides; exported in index and browser); views.ts checkMeasure(report) + sides checks (VW010); core aggregate.ts Measure.where/minus, AggregateGroup.sides, AggregateQuery.sides (totals); records.aggregate FILTER / CASE / CROSS JOIN LATERAL sd_s(k, sign); ui model/report.ts labels (linked object name for a|-b, condition in default label).
- Next step uses: examples/inventory stock_balance report; links by key come next (03).
- Run: pnpm vitest run packages/core/src/data/report.test.ts packages/cli/src/inventory.test.ts
- Decision: D-134.
- Open: drill-down links drop a|-b and child-row filters; studio report editor does not offer these forms.

### 01-report-child-rows — done (df5224b)
- What exists: spec views.ts checkReport widens fields with `<table>.<field>` (FieldInfo.sub, VW009 one table / not a table); core records.aggregate joins child table (sd_c) to parent (sd_p); report.ts reportDef() for dotted runtime filters; query.ts accepts dotted filter keys; ui model/report.ts reportField(), drill-down keeps parent filters only.
- Next step uses: same report path; measures stay `fn:field` strings (02 adds conditions).
- Run: pnpm specdesk render --text examples/purchasing /purchase_order/views/items_bought
- Decision: D-133 (dotted names, no `source` key; count counts child rows).
- Open: studio report editor does not offer child fields in its pickers yet; list pages cannot filter by child rows.

### 09-release-and-hosting — done (a8ff664)
- What exists: version 0.1.0 in all packages; CHANGELOG.md; .github/workflows/release.yml (on tag v*: check, test, docs site, GitHub release with the CHANGELOG section; GHCR push only if repo variable PUBLISH_IMAGE=true); roadmap proposal in PROJECT.md §5; docs/steps/faz-10/01..06 (proposed).
- Not done (needs the user): license confirmation, image/npm publishing, docs and demo hosting, OpenRouter baseline (D-132). No tag pushed; nothing published.
- Next step uses: examples/inventory/README.md gap list; packages/evals/builds/inventory.yaml.
- Run: `git tag v0.1.0 && git push origin v0.1.0` makes the release once the user agrees.
- Open: tests leave temp folders under /tmp (about 2000 after a day of runs filled the disk); clean up in tests or the runner.

## Tried and dropped
- (none)
