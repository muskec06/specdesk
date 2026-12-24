# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 03-real-preview
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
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
| [01a-time-zone-server](steps/faz-22/01a-time-zone-server.md) | done | e83cf9c |
| [01b-time-zone-screens](steps/faz-22/01b-time-zone-screens.md) | done | 6fef4ec |
| [02-studio-look](steps/faz-22/02-studio-look.md) | done | e02d448 |
| [03-real-preview](steps/faz-22/03-real-preview.md) | pending | |
| [04-tree-view](steps/faz-22/04-tree-view.md) | pending | |
| [05-gantt-view](steps/faz-22/05-gantt-view.md) | pending | |
| [06-phase-22-close](steps/faz-22/06-phase-22-close.md) | pending | |

## Latest handoff notes

### faz-22/02 — done (e02d448)

- Has: `studioName(group, key, lang)` (ui model/studio-names.ts); `CARD`, `STACK`, `Setting`, `Fold`, `RowButton`, `FieldNames` (app/studio-parts.tsx); folds and `BlockSetting` in page-editor.tsx; `humanize` in the spec's browser export
- Next step uses: `StudioPreview` (studio-draft.tsx) is a card of its own below the settings; it gets `path`, the draft and `route`
- Run: `node scripts/ui-studio-fit.mjs` (every studio screen at 1280 px in TR and EN; nightly), `npx vitest run packages/ui/src/app/studio-names.test.tsx`
- Decision: D-241 (names of spec keys; inputs are named by the words shown)
- Open: a long workflow diagram is scaled to its card, so its text gets small; studio chunk 76 of 80 KB

### faz-22/01b — done (6fef4ec)

- Has: `ui/model/clock.ts` (`clockText`, `clockValue`, `zoneCity`), `ui/app/zone.ts` (`useZone`, `ZoneContext` for pages without the app), `inZone(model, o)` (views.ts); widgets hold a time as UTC text and show it on the app's clock; `timezone` in the public form the server sends; calendar, dashboard periods, timeline, assignments, filters in the zone
- Next step uses: nothing of it; a new time input takes `clockText`/`clockValue`, a new view `model.app.timezone`
- Run: `node scripts/ui-zone.mjs` (browser in New York, app a day off UTC; nightly), `npx vitest run packages/ui/src/model/timezone.test.ts`
- Decision: a URL prefill without an offset (`seen=2027-01-02T09:00`) is on the app's clock
- Open: a date-only value for a datetime filter still means UTC midnight

### faz-22/01a — done (e83cf9c)

- Has: `timezone` in app.yaml, on the app and every object of the model; `spec/zone.ts` (`localDate`, `dayStart`, `wallClock`, `fromWallClock`, `zonedIso`, `zoneProblem`); `nextRun(cron, after, zone)`; `ctx.today` in hooks and jobs; `alignReportMails`; list in the studio's app settings
- Next step uses: `zone.ts` through `@specdesk/spec/browser`; `defaultValue(f, now, zone)`; `fmtOf` (ui views.ts) formats in the zone already, the plain formats in views.ts, calendar.ts, `periodStart` and kpi ranges in dashboard.ts, datetime inputs (`form.utc`), table-editor, public-form, condition-editor and list.tsx do not
- Run: `npx vitest run packages/cli/src/timezone.test.ts packages/spec/src/zone.test.ts`
- Decision: D-240; step 01 split in two
- Open: until 01b the browser fills `today` of a new form in UTC; a date-only value for a datetime filter still means UTC midnight

## Tried and dropped
- (none)
