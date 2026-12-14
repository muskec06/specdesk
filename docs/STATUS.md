# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-8/11
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
**Last report:** [2026-12-14 Phase 8 interim 2](reports/2026-12-14-faz-8-ara-2.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7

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
| 8 | Reports, print, files, i18n | active |
| 9 | Productization (Docker, docs, demo) | pending |

## Phase 8 — Reports, print, files, i18n

| Step | Status | Commit |
| --- | --- | --- |
| [01-file-storage](steps/faz-8/01-file-storage.md) | done | 9e4dd63 |
| [02-attachment-ui](steps/faz-8/02-attachment-ui.md) | done | cb7e64c |
| [03-export](steps/faz-8/03-export.md) | done | c4e81d6 |
| [04a-import-core](steps/faz-8/04a-import-core.md) | done | fff409d |
| [04b-import-ui](steps/faz-8/04b-import-ui.md) | done | 5dae491 |
| [05-report-spec](steps/faz-8/05-report-spec.md) | done | 3920a2f |
| [06a-report-screen](steps/faz-8/06a-report-screen.md) | done | 552ac4e |
| [06b-report-studio](steps/faz-8/06b-report-studio.md) | done | ae80416 |
| [07a-print-spec](steps/faz-8/07a-print-spec.md) | done | 856bebb |
| [07b-print-page](steps/faz-8/07b-print-page.md) | done | 92bc621 |
| [08a-pdf-render](steps/faz-8/08a-pdf-render.md) | done | 7964790 |
| [08b-pdf-api](steps/faz-8/08b-pdf-api.md) | done | 57b3318 |
| [09a-spec-i18n](steps/faz-8/09a-spec-i18n.md) | done | 0131a7f |
| [09b-ui-i18n](steps/faz-8/09b-ui-i18n.md) | done | 5e1fc3b |
| [10-phase-8-e2e](steps/faz-8/10-phase-8-e2e.md) | done | 40a127e |
| [11-faz-9-plani](steps/faz-8/11-faz-9-plani.md) | pending | |

## Latest handoff notes

### 10-phase-8-e2e — done (40a127e)
- Has: ui-smoke step "imported a CSV" (smoke-out/14-import.png); evals tasks add-report, import-rows (+ replays); llms.txt "Files, reports, print, import".
- Next step uses: docs/PROJECT.md phase 9 definition for the phase-9 plan.
- Run: pnpm -s smoke:ui ; npx vitest run --project node packages/evals/src/harness.test.ts
- Decision: D-117. Nightly dispatched on 40a127e: green.
- Open: llms.txt is at 3.9 KB of its 4 KB budget.

### 09b-ui-i18n — done (5e1fc3b)
- Has: platform userLang/setUserLang, PATCH /_auth/me {lang}, Me.lang, AppSource.setLang; i18n appLangs/LANG_NAMES, AppState.langs; object-editor labelText/labelOps (labelMissing, labelFallback), studio check warnings list (StudioCheck.warnings).
- Next step uses: the phase-8 e2e can switch language through the shell button (saved on the user).
- Run: npx vitest run --project ui packages/ui/src/app/app.test.tsx
- Decision: D-116.
- Open: view/page/menu editors do not show missing-language markers yet; formats already follow the language (Intl via LOCALES).

### 09a-spec-i18n — done (0131a7f)
- Has: spec/src/i18n.ts (textEntries, checkTranslations → IN001), AppDef.languages, LoadResult.warnings; cli/src/i18n.ts (i18n export|import); check prints warnings, JSON has `warnings`.
- Next step uses: model.app.languages for the UI language list; LoadResult.warnings (IN001) for the studio check panel.
- Run: pnpm specdesk i18n export examples/purchasing --lang tr --missing
- Decision: D-115 (warnings do not block; CSV key file#path; one-line language maps).
- Open: humanized labels (no label written) are not checked; notification titles are English templates.

## Tried and dropped
- (none)
