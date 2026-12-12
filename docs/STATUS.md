# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-3/08-ui-e2e
**Report counter:** 3/4 completed steps (interim report at 4; phase report at phase end)
**Last report:** [2026-12-12 Phase 3 interim](reports/2026-12-12-faz-3-ara.md)
**Completed phases:** 0, 1, 2

## Phases

| Phase | Name | Status |
| --- | --- | --- |
| 0 | Foundation (toolchain, spec v0, validator) | done |
| 1 | Data layer (spec → schema, CRUD) | done |
| 2 | API and authorization | done |
| 3 | UI core (shell, list, form) | active |
| 4 | View language (kanban, master-detail, dashboard, custom page) | pending |
| 5 | Business logic (hooks, workflow, computed fields) | pending |
| 6 | Agent tooling (MCP, scaffold, eval) | pending |
| 7 | Low-code studio | pending |
| 8 | Reports, print, files, i18n | pending |
| 9 | Productization (Docker, docs, demo) | pending |

## Phase 3 — UI core

| Step | Status | Commit |
| --- | --- | --- |
| [01-ui-package](steps/faz-3/01-ui-package.md) | done | 88d0359 |
| [02-view-model](steps/faz-3/02-view-model.md) | done | 92d14d6 |
| [03-render-text](steps/faz-3/03-render-text.md) | done | 49b95ef |
| [04-app-shell](steps/faz-3/04-app-shell.md) | done | ddbca91 |
| [05-list-view](steps/faz-3/05-list-view.md) | done | 51e78eb |
| [06-form-view](steps/faz-3/06-form-view.md) | done | 04364b3 |
| [07-link-and-table-editors](steps/faz-3/07-link-and-table-editors.md) | done | 3f1c3ae |
| [08-ui-e2e](steps/faz-3/08-ui-e2e.md) | pending | |
| [09-faz-4-plani](steps/faz-3/09-faz-4-plani.md) | pending | |

## Latest handoff notes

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

### 05-list-view — done (51e78eb)
- Has: ui/src/app/list.tsx (`ListPage`: FilterBar, TanStack Table, pager, skeleton/empty/error, keys); model/filters.ts (`parseFilters`, `addFilter`, `removeFilter`, `toggleSort`, `sortOf`, `pageQuery`, `operatorsFor`, `filterableFields`); components `NativeSelect`; Column has `type`; testing/fake-source.ts (`fakeSource`)
- Next step uses: ObjectPage form placeholder in app.tsx (`data-testid="page"`) → FormPage; `loadFormView`; fakeSource for tests (insert/update reject today — extend)
- Run: pnpm vitest run --project ui packages/ui/src/app
- Decision: D-048 (URL = query string, sort cycle, filter bar, keys)
- Open: link fields not filterable until the link picker (07)

## Tried and dropped
- (none)
