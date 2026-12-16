# Phase 10 — history

Old handoff notes moved out of STATUS.md.

### 01-report-child-rows — done (df5224b)
- What exists: spec views.ts checkReport widens fields with `<table>.<field>` (FieldInfo.sub, VW009 one table / not a table); core records.aggregate joins child table (sd_c) to parent (sd_p); report.ts reportDef() for dotted runtime filters; query.ts accepts dotted filter keys; ui model/report.ts reportField(), drill-down keeps parent filters only.
- Next step uses: same report path; measures stay `fn:field` strings (02 adds conditions).
- Run: pnpm specdesk render --text examples/purchasing /purchase_order/views/items_bought
- Decision: D-133 (dotted names, no `source` key; count counts child rows).
- Open: studio report editor does not offer child fields in its pickers yet; list pages cannot filter by child rows.

### 02-conditional-measures — done (ce331b6)
- What exists: spec/src/measure.ts (parseMeasure, parseSides; exported in index and browser); views.ts checkMeasure(report) + sides checks (VW010); core aggregate.ts Measure.where/minus, AggregateGroup.sides, AggregateQuery.sides (totals); records.aggregate FILTER / CASE / CROSS JOIN LATERAL sd_s(k, sign); ui model/report.ts labels (linked object name for a|-b, condition in default label).
- Next step uses: examples/inventory stock_balance report; links by key come next (03).
- Run: pnpm vitest run packages/core/src/data/report.test.ts packages/cli/src/inventory.test.ts
- Decision: D-134.
- Open: drill-down links drop a|-b and child-row filters; studio report editor does not offer these forms.

### 05-studio-packages — done (d5fc483)
- What exists: spec model.packages (fs.ts loadSpecDir); ui model/studio.ts StudioItem.package/source; app/object-editor.tsx ObjectEditor(extend) and PackageFields; studio.tsx read-only branch; cli render.ts studio dump "package:" lines; server PACKAGE_ASSETS (/_pkg-assets/<name>/), cli package-assets.ts for serve/demo; contacts assets/contact.svg.
- Next step uses: examples/inventory and purchasing for the phase e2e (06).
- Run: pnpm specdesk render --text examples/purchasing /studio/object/contact
- Decision: D-137.
- Open: menu editor does not offer `<object>/<view>` items yet; studio report editor lacks the Phase 10 report forms.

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

### 06-phase-10-e2e-and-plan — done (5826301)
- What exists: eval rerun packages/evals/results/2026-12-16-sonnet-subagent.jsonl (36/36, median 7.6k) + README table; inventory rebuild (round 3, 4/4, 34 calls) in examples/inventory/README.md; spec VW011 (menu item twice); scaffold reports `menu: + <name>`; docs/steps/faz-11/01..05.
- Next step uses: core outbox (core/notify/notify.ts, sd_core.outbox, D-076) for 01 SMTP sender.
- Run: node packages/evals/dist/agent-cli.js prepare <task> <wd>
- Decision: D-138. Phase report: reports/2026-12-16-faz-10-faz-sonu.md.
- Open: the scorer runs db_apply itself (strict check in faz-11/04); dashboard-kpi slower (VW007 kpi+label); drill-down drops child-row/side filters.

## Phase 10 — Spec language v2

| Step | Status | Commit |
| --- | --- | --- |
| [01-report-child-rows](../steps/faz-10/01-report-child-rows.md) | done | df5224b |
| [02-conditional-measures](../steps/faz-10/02-conditional-measures.md) | done | ce331b6 |
| [03-link-by-key](../steps/faz-10/03-link-by-key.md) | done | 6d06a8e |
| [04-menu-views-and-bounds](../steps/faz-10/04-menu-views-and-bounds.md) | done | 63c1355 |
| [05-studio-packages](../steps/faz-10/05-studio-packages.md) | done | d5fc483 |
| [06-phase-10-e2e-and-plan](../steps/faz-10/06-phase-10-e2e-and-plan.md) | done | 5826301 |

### 06-phase-10-e2e-and-plan — done (5826301)
- What exists: eval rerun packages/evals/results/2026-12-16-sonnet-subagent.jsonl (36/36, median 7.6k) + README table; inventory rebuild (round 3, 4/4, 34 calls) in examples/inventory/README.md; spec VW011 (menu item twice); scaffold reports `menu: + <name>`; docs/steps/faz-11/01..05.
- Next step uses: core outbox (core/notify/notify.ts, sd_core.outbox, D-076) for 01 SMTP sender.
- Run: node packages/evals/dist/agent-cli.js prepare <task> <wd>
- Decision: D-138. Phase report: reports/2026-12-16-faz-10-faz-sonu.md.
- Open: the scorer runs db_apply itself (strict check in faz-11/04); dashboard-kpi slower (VW007 kpi+label); drill-down drops child-row/side filters.
