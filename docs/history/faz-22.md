# Phase 22 — Time and structure (history)

## Steps

| Step | Status | Commit |
| --- | --- | --- |
| [01a-time-zone-server](../steps/faz-22/01a-time-zone-server.md) | done | e83cf9c |
| [01b-time-zone-screens](../steps/faz-22/01b-time-zone-screens.md) | done | 6fef4ec |
| [02-studio-look](../steps/faz-22/02-studio-look.md) | done | e02d448 |
| [03a-preview-server](../steps/faz-22/03a-preview-server.md) | done | 9e2e049 |
| [03b-preview-screen](../steps/faz-22/03b-preview-screen.md) | done | f76c7a3 |
| [04-tree-view](../steps/faz-22/04-tree-view.md) | done | ecd4d03 |
| [05-gantt-view](../steps/faz-22/05-gantt-view.md) | done | c0c1452 |
| [06-phase-22-close](../steps/faz-22/06-phase-22-close.md) | done | 702b4c2 |

## Handoff notes

### faz-22/01a — done (e83cf9c)

- Has: `timezone` in app.yaml, on the app and every object of the model; `spec/zone.ts` (`localDate`, `dayStart`, `wallClock`, `fromWallClock`, `zonedIso`, `zoneProblem`); `nextRun(cron, after, zone)`; `ctx.today` in hooks and jobs; `alignReportMails`; list in the studio's app settings
- Next step uses: `zone.ts` through `@specdesk/spec/browser`; `defaultValue(f, now, zone)`; `fmtOf` (ui views.ts) formats in the zone already, the plain formats in views.ts, calendar.ts, `periodStart` and kpi ranges in dashboard.ts, datetime inputs (`form.utc`), table-editor, public-form, condition-editor and list.tsx do not
- Run: `npx vitest run packages/cli/src/timezone.test.ts packages/spec/src/zone.test.ts`
- Decision: D-240; step 01 split in two
- Open: until 01b the browser fills `today` of a new form in UTC; a date-only value for a datetime filter still means UTC midnight

### faz-22/01b — done (6fef4ec)

- Has: `ui/model/clock.ts` (`clockText`, `clockValue`, `zoneCity`), `ui/app/zone.ts` (`useZone`, `ZoneContext` for pages without the app), `inZone(model, o)` (views.ts); widgets hold a time as UTC text and show it on the app's clock; `timezone` in the public form the server sends; calendar, dashboard periods, timeline, assignments, filters in the zone
- Next step uses: nothing of it; a new time input takes `clockText`/`clockValue`, a new view `model.app.timezone`
- Run: `node scripts/ui-zone.mjs` (browser in New York, app a day off UTC; nightly), `npx vitest run packages/ui/src/model/timezone.test.ts`
- Decision: a URL prefill without an offset (`seen=2027-01-02T09:00`) is on the app's clock
- Open: a date-only value for a datetime filter still means UTC midnight

### faz-22/02 — done (e02d448)

- Has: `studioName(group, key, lang)` (ui model/studio-names.ts); `CARD`, `STACK`, `Setting`, `Fold`, `RowButton`, `FieldNames` (app/studio-parts.tsx); folds and `BlockSetting` in page-editor.tsx; `humanize` in the spec's browser export
- Next step uses: `StudioPreview` (studio-draft.tsx) is a card of its own below the settings; it gets `path`, the draft and `route`
- Run: `node scripts/ui-studio-fit.mjs` (every studio screen at 1280 px in TR and EN; nightly), `npx vitest run packages/ui/src/app/studio-names.test.tsx`
- Decision: D-241 (names of spec keys; inputs are named by the words shown)
- Open: a long workflow diagram is scaled to its card, so its text gets small; studio chunk 76 of 80 KB

### faz-22/03a — done (9e2e049)

- Has: `createSandboxes` (cli sandbox.ts: `open(model, as)`, `get(id, url)`, `close`), `sandbox`/`sandboxGet` of `StudioBackend`, `POST /_studio/sandbox` {path, ops, as?} → {id} or {lines}, `GET /_studio/sandbox/<id>/<api path>`; codes ST005 (read-only), ST006 (not kept, start again)
- Next step uses: `createHttpSource({ baseUrl: '/api/v1/_studio/sandbox/<id>' })` is a whole `AppSource`; `/_live` is ST006 there; the asker of `studioPreview` in studio-draft.tsx shows the pause and the last picture; `UI_CSP` (server app.ts) forbids frames
- Run: `npx vitest run packages/cli/src/sandbox.test.ts`
- Decision: D-242; step 03 split in two, the screen in a frame of its own address
- Open: the first picture takes 1.5–2 s (new database), later view edits reuse it; studio chunk 76 of 80 KB; hooks do not run, so fields a hook fills are empty

### faz-22/03b — done (f76c7a3)

- Has: page `/_preview` (ui app/preview.tsx: `PreviewFrame`, `previewSource`, `recordRoute`, `ownStorage`), messages in model/preview.ts, `PreviewScreen` in studio-draft.tsx, `studioSandbox` of the source; `Home`, `Page`, `ObjectPage` moved to app/screens.tsx
- Next step uses: a new view type goes into `ObjectPage` (screens.tsx) and is in the preview by itself; the frame reads `/<object>/@n` too
- Run: `node scripts/ui-preview.mjs` (edit drawn before Save, roles, refused writes; nightly), `npx vitest run packages/ui/src/app/preview.test.tsx`
- Decision: the frame draws at 1080 px, scaled to its card; one may walk inside it, a button leads back
- Open: the preview stands below the settings, so a long page scrolls to it; a tab with an older service worker shows no preview until "Reload"; app chunk budget 280 of 290 KB, studio 77 of 80 KB

### faz-22/04 — done (ecd4d03)

- Has: view type `tree` (`TreeViewDef`; `Field.tree` set in load.ts), `checkTree` in records.ts (DV025), `ListQuery.tree` + `children`, `GET /<object>/_tree/<field>?under=`, ui model/tree.ts + app/tree.tsx, `renderTree`, example `warehouse/places`
- Next step uses: places a view type is named in: spec views.ts, model.ts, field-access.ts, codes.ts, summary.ts; ui views.ts, view-editor.ts, studio-names.ts, i18n `studio.viewType.*`, screens.tsx; cli render.ts; studio-coverage.test.ts
- Run: `npx vitest run packages/core/src/data/tree.test.ts packages/ui/src/app/tree.test.tsx` (the first also nightly on PostgreSQL)
- Decision: D-243; `specdesk schema views` may be 2990 characters now
- Open: loops made before the view was added are missing in the tree (the list has them); app chunk 282 of 290 KB, studio 77 of 80 KB

### faz-22/05 — done (c0c1452)

- Has: view type `gantt` (`GanttViewDef`), ui model/gantt.ts (`loadGanttView`, `movedBar`, `saveBar`, `ganttColumns`), app/gantt.tsx (a lazy chunk), `renderGantt`; `rangeQueries`, `toEvent`, `shiftDays` shared with the calendar; example `purchase_order/deliveries`
- Next step uses: nothing of it; vitest.config.ts gives each run one temporary folder and removes it
- Run: `node scripts/ui-gantt.mjs` (moves, a refused move, 500 bars; nightly), `npx vitest run packages/ui/src/app/gantt.test.tsx`
- Decision: D-244; `specdesk schema views` may be 3080 characters now
- Open: a tablet's finger scrolls, dates change on the form there; the line does not scroll by itself while a bar is drawn past its edge; app chunk 288 of 290 KB, so the next screen needs room first

### faz-22/06 — done (702b4c2)

- Has: eval task `plan-time`, results after phase 22 (packages/evals/results/README.md); steps of Phase 23
- Next step uses: scripts/bundle-size.mjs (`BUDGET_KB`), app/gantt.tsx, model/tree.ts, datetime filters in core's query
- Run: `node packages/evals/dist/agent-cli.js prepare <task> <dir>`
- Decision: D-245 (Phase 23: currencies, recurring records, Excel files, correcting closed records)
- Open: an example in the schema must look like one (a run took `timezone: Europe/Istanbul` for the app's setting); real phone, captcha, penetration test, release answers → user
