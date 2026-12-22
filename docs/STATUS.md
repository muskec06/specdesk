# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 05-offline-reading
**Report counter:** 2 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-22-faz-18-ara.md](reports/2026-12-22-faz-18-ara.md)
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
| [02a-leftovers](steps/faz-18/02a-leftovers.md) | done | 98eba34 |
| [02b-search-speed](steps/faz-18/02b-search-speed.md) | done | adf344f |
| [02c-visual-polish](steps/faz-18/02c-visual-polish.md) | done | 770132f |
| [03-phone-layout](steps/faz-18/03-phone-layout.md) | done | 03e29d0 |
| [04-installable](steps/faz-18/04-installable.md) | done | 1bd442b |
| [05-offline-reading](steps/faz-18/05-offline-reading.md) | pending | |
| [06-phase-18-close](steps/faz-18/06-phase-18-close.md) | pending | |

## Latest handoff notes

### faz-18/04-installable — done (1bd442b)
- Has: server `pwa.ts` (`buildShell`: page head, manifest, worker, letter icon; `WORKER` text), ui `app/updates.ts` (`startWorker`, `useUpdateReady`, `reloadToUpdate`), `app/offline.tsx` (`OfflinePage`), `theme.icon`, `scripts/ui-offline.mjs` in the nightly
- Next step uses: `SourceError.unreachable` (status 0, 502-504) and the `offline` status in app.tsx `Root` are where kept records would open the app; the worker never touches `/api/`; kept sets are named `sd-shell-<version>`
- Run: `node scripts/ui-offline.mjs` (after build and build:app), `npx vitest run packages/ui/src/app/updates.test.tsx packages/server/src/app.test.ts`
- Decision: D-205 (files from one kept set of one version; the user's reload switches; API never kept)
- Open: the examples have no `theme.icon`, so on an iPhone they get no icon; tested in Chromium only

### faz-18/03-phone-layout — done (03e29d0)
- Has: ui `app/phone.ts` (`usePhone`), `app/record-cards.tsx` (`RecordCards`), CSS variant `touch:` and `.sd-tap` in tokens.css; drawer as a dialog with the account actions; form action bar; board Move menu; calendar day list; `scripts/ui-phone.mjs` in the nightly (86 screens, 0 problems; 82 of 82 failed before)
- Next step uses: `viewport-fit=cover` and safe-area insets are in place for the installed app; bars at the bottom are `z-20`
- Run: `node scripts/ui-phone.mjs` (after build and build:app), `npx vitest run packages/ui/src/app/phone.test.tsx`
- Decision: D-204 (phone layout is derived, no spec keys; 44 px on phones and touch screens)
- Open: reports still scroll sideways in their box; long bar charts show only the highest value; the studio is not laid out for a phone; checked in Chromium's phone emulation, not on a real iPhone

### faz-18/02c-visual-polish — done (770132f)
- Has: spec icons.ts (`ICON_NAMES`), tone.ts (`optionTones`), keys `icon`, `tone`, `sample`, `logo_dark`; ui components/icon.tsx, logo.tsx, app/lazy-page.tsx (studio, proposals, integrations), model/views.ts `currentHref`, workflow.ts `tonesOf`, charts.tsx `partColors`; core sample.ts `history`, `userOf`
- Next step uses: app/form.tsx (side column under `@4xl`, header buttons), table-editor.tsx (scrolls sideways on a phone), list.tsx, shell.tsx header and demo banner
- Run: `node scripts/ui-visual.mjs` (after build and build:app), `npx vitest run packages/spec/src/tone.test.ts packages/ui/src`
- Decision: D-203; a wrong key inside a map form is now named (issues.ts `invalid_union`); `schema` budget 2900
- Open: the compare block says "sum Total" without a label; long item names are still cut in child tables at 1280 px; the studio has no picker for `icon` and `tone`

## Tried and dropped
- (none)
