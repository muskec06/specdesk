# Phase 22 — Time and structure (history)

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
