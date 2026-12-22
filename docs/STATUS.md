# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 04c2-rebuild
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-22-faz-17-ara.md](reports/2026-12-22-faz-17-ara.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16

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
| 17 | Third reference app | active |

## Phase 17 — Third reference app

| Step | Status | Commit |
| --- | --- | --- |
| [01-proposal-checks](steps/faz-17/01-proposal-checks.md) | done | 1051978 |
| [02-helpdesk-build](steps/faz-17/02-helpdesk-build.md) | done | 0e01a80 |
| [03-my-work](steps/faz-17/03-my-work.md) | done | 6c1b945 |
| [04a-dynamic-filters](steps/faz-17/04a-dynamic-filters.md) | done | 0736351 |
| [04b1-row-rules](steps/faz-17/04b1-row-rules.md) | done | 5bd8ca8 |
| [04b2-field-rules](steps/faz-17/04b2-field-rules.md) | done | e5deab2 |
| [04c1-authoring-gaps](steps/faz-17/04c1-authoring-gaps.md) | done | 48c1604 |
| [04c2-rebuild](steps/faz-17/04c2-rebuild.md) | pending | |
| [05-small-models](steps/faz-17/05-small-models.md) | pending | |
| [06-phase-17-close](steps/faz-17/06-phase-17-close.md) | pending | |

## Latest handoff notes

### faz-17/04c1-authoring-gaps — done (48c1604)
- Has: core hooks/records.ts (`hookRecords`: refuses unknown list keys and updates without a version), records.ts `transition(..., { values })`, spec `hooksSummary` (`schema hooks`), views `color_by` on kanban and `hidden` in _app.yaml, `seriesColor` in charts.tsx, component CSS with the UI's classes, helpdesk render goldens (packages/cli/fixtures/render/helpdesk)
- Next step uses: MCP `data`: `transition` with `values`, `list` of object `user`; examples/helpdesk/README.md gap list (13 and 14 left); packages/evals/builds/helpdesk.yaml
- Run: `npx vitest run packages/cli/src/render.test.ts packages/core/src/hooks`
- Decision: D-197; 04c was split into 04c1 (platform) and 04c2 (checks and rebuild)
- Open: board colors follow the option order, not severity; the studio edits neither `color_by` nor `hidden` with buttons (YAML tab only)

### faz-17/04b2-field-rules — done (e5deab2)
- Has: spec field-access.ts (`mayReadField`, `mayWriteField`, `hiddenFields`, `modelFor(model, roles)`), field-rules.ts (SD048 checks), core records.ts (`seenBy`, `shownTo`, `fieldIssues`), `/_spec` per caller, studio settings read/write
- Next step uses: `modelFor` for hiding objects from the menu; helpdesk now has 5 objects (`ticket.internal_notes` instead of `ticket_note`)
- Run: `npx vitest run field-rules`; `pnpm specdesk render --text examples/helpdesk /ticket/new --as requester`
- Decision: D-196; child fields take the rule of their table field; hooks and webhooks see every field
- Open: the studio uses the app model of the signed-in user, so someone who edits the spec without a field's read role does not see that field in the view editor's choices (the YAML shows it)

### faz-17/04b1-row-rules — done (5bd8ca8)
- Has: spec permissions.ts (`access` → none | all | RowRule[], `allows(def, access, doc, ctx)`, `readRuleFields`), core conditions.ts (`condition`, `rowCondition`), permissions.ts (`seesHistory`, `historyAccess`), records.ts `checkRowRule` (PE004), live.ts `rowOf`; SD047 in load.ts; studio field "Rows where"
- Next step uses: the same entry points for field rules: `read`/`visible` in records.ts, `parseQuery` and `queryableFields` (filter, sort, group, search on a hidden field), timeline.ts `visibleChanges`, proposals `values`, links `lookup`, webhooks stay whole
- Run: `npx vitest run packages/core/src/data/row-rules.test.ts` (a test per read path; SQL and memory agree)
- Decision: D-195; one rule per role (no list of rules); users link only records they may read (breaking)
- Open: notifications of a workflow go to the named roles whatever rows they read; a transition that takes the record out of the rows leaves the form on "not found"

## Tried and dropped
- (none)
