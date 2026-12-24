# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 01a-time-zone-server
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-23-faz-21-faz-sonu.md](reports/2026-12-23-faz-21-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21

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
| 22 | Time and structure | active |

## Phase 22 — Time and structure

| Step | Status | Commit |
| --- | --- | --- |
| [01a-time-zone-server](steps/faz-22/01a-time-zone-server.md) | pending | |
| [01b-time-zone-screens](steps/faz-22/01b-time-zone-screens.md) | pending | |
| [02-studio-look](steps/faz-22/02-studio-look.md) | pending | |
| [03-real-preview](steps/faz-22/03-real-preview.md) | pending | |
| [04-tree-view](steps/faz-22/04-tree-view.md) | pending | |
| [05-gantt-view](steps/faz-22/05-gantt-view.md) | pending | |
| [06-phase-22-close](steps/faz-22/06-phase-22-close.md) | pending | |

## Latest handoff notes

### faz-21/06 — done (c4ed19a)

- Has: eval task `public-form`, results after phase 21 (evals/results/README.md); FM004 hint with the lines to write (spec public-forms.ts); steps of Phase 22
- Next step uses: `today()` and date defaults (core), `FormatOptions.timeZone` (ui model/format.ts, UTC now), report mail hour and job cron in UTC; platform schema 14
- Run: `node packages/evals/dist/agent-cli.js prepare <task> <dir>`
- Decision: D-239 (Phase 22: time zone, studio look and real preview, tree, Gantt)
- Open: a new role is refused in whichever file is written first (one lost call per run); the agent guide has 3 of 4096 bytes left; real phone, captcha, penetration test, release answers → user

### faz-21/05 — done (966b784)

- Has: `GET /_studio/model` (server studio.ts, cli studio.ts), `useSpecModel` (ui studio-draft.tsx) in every editor; `link-rows.tsx` (`TargetSelect`, `AddLink`, `LinkRows`), picture rows, file types and sample lines; `setPlainLang`, `textMap`, `plainText` (ui object-editor.ts)
- Next step uses: `TEXT_FORMS` and `PLAIN_INPUTS` in studio-coverage.test.ts (every typed form with its reason); studio 82 actions of 85, without an Apply before the views
- Run: `node scripts/ui-studio.mjs`
- Decision: D-237 (a plain text is in the app's first language), D-238 (editors choose from the saved spec)
- Open: the field table of the object editor is wider than its card at 1280 px; no findings of step 20/06 were left

### faz-21/04d — done (753c2c5)

- Has: `app/form-editor.tsx` + `model/form-editor.ts` (`formRows`, `newFormSteps`, ops), `spec/form-fields.ts` (`formRefusal`, `neededFields`, shared by `check` and the studio), `labels` of a form, studio item `app/forms`
- Next step uses: `useStudioDraft` and `FieldList` (`extra`); fields come from the running model, so a new object needs Apply before it can have a form (05 may lift this)
- Run: `npx vitest run packages/ui/src/app/form-editor.test.tsx`; `node scripts/ui-studio.mjs`
- Decision: D-236 (UI size: start 280, app 290, studio 80 KB)
- Open: if the last of the three writes of a new form fails, the role stays (harmless; the next try uses it)



## Tried and dropped
- (none)
