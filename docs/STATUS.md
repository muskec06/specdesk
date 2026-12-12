# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-4/01-view-spec
**Report counter:** 0/4 completed steps (interim report at 4; phase report at phase end)
**Last report:** [2026-12-12 Phase 3 end](reports/2026-12-12-faz-3-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3

## Phases

| Phase | Name | Status |
| --- | --- | --- |
| 0 | Foundation (toolchain, spec v0, validator) | done |
| 1 | Data layer (spec → schema, CRUD) | done |
| 2 | API and authorization | done |
| 3 | UI core (shell, list, form) | done |
| 4 | View language (kanban, master-detail, dashboard, custom page) | active |
| 5 | Business logic (hooks, workflow, computed fields) | pending |
| 6 | Agent tooling (MCP, scaffold, eval) | pending |
| 7 | Low-code studio | pending |
| 8 | Reports, print, files, i18n | pending |
| 9 | Productization (Docker, docs, demo) | pending |

## Phase 4 — View language

| Step | Status | Commit |
| --- | --- | --- |
| [01-view-spec](steps/faz-4/01-view-spec.md) | pending | |
| [02-list-and-form-views](steps/faz-4/02-list-and-form-views.md) | pending | |
| [03-saved-filters-and-bulk-actions](steps/faz-4/03-saved-filters-and-bulk-actions.md) | pending | |
| [04-kanban](steps/faz-4/04-kanban.md) | pending | |
| [05-master-detail](steps/faz-4/05-master-detail.md) | pending | |
| [06-dashboard](steps/faz-4/06-dashboard.md) | pending | |
| [07-calendar](steps/faz-4/07-calendar.md) | pending | |
| [08-custom-page](steps/faz-4/08-custom-page.md) | pending | |
| [09-views-e2e](steps/faz-4/09-views-e2e.md) | pending | |
| [10-faz-5-plani](steps/faz-4/10-faz-5-plani.md) | pending | |

## Latest handoff notes

### 08-ui-e2e — done (7c81cd6)
- Has: packages/ui/src/e2e (global-setup.ts starts server on PGlite in Node; purchasing.test.tsx drives App over HTTP with a cookie jar; users.ts); vitest project `ui-e2e`; goldens pr-form, item-list, supplier-list, supplier-form; scripts/ui-smoke.mjs (`pnpm smoke:ui`) + nightly job `ui-smoke` (run 49040379545 green, screenshots artifact); styles/tokens.test.ts (AA contrast)
- Next step uses: docs/PROJECT.md Phase 4 section; this phase's notes for the report
- Run: pnpm vitest run --project ui-e2e
- Decision: D-051; light success/warning tokens darkened for AA
- Open: the interim report due at 4/4 is folded into the Phase 3 report (next step); e2e tests in purchasing.test.tsx run in order (the order test uses the request)

### 07-link-and-table-editors — done (3f1c3ae)
- Has: ui/src/app/link-picker.tsx (`LinkPicker`, `pickQuery`), table-editor.tsx (`TableEditor`, `newRow`), widgets.tsx (`Widget`, `toApi`, `rowsToApi`, `editableField`, `labelClass`); FormField.table rows have `issues` by child field; fakeSource supports `[like]`
- Next step uses: the built UI served by `specdesk serve` (dist-app); roles buyer/requester/approver of examples/purchasing; Playwright at /opt/pw-browsers (nightly only, D-011)
- Run: pnpm vitest run --project ui packages/ui/src/app/editors.test.tsx
- Decision: D-050
- Open: computed child values (amount) are shown as stored until Phase 5 computes them live

### 06-form-view — done (04364b3)
- Has: ui/src/app/form.tsx (`FormPage`: Widget per type, ReadOnly, History, delete dialog, leave guard via useBlocker, Ctrl/⌘S); views `loadFormData`, ViewOptions.now (create defaults); spec `defaultValue` (moved from core); App uses createBrowserRouter/createMemoryRouter; fakeSource has insert/update/remove/audit
- Next step uses: Widget in form.tsx (link and table fields are read-only today: `editable` excludes `f.link`/`f.table`); `source.lookup`/`list` for the picker; FormField.link/table
- Run: pnpm vitest run --project ui packages/ui/src/app/form.test.tsx
- Decision: D-049
- Open: attachment upload is a placeholder (Phase 8); 'today' default is the UTC date

## Tried and dropped
- (none)
