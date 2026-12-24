# Phase 22 — Time and structure (history)

## Handoff notes

### faz-22/01a — done (e83cf9c)

- Has: `timezone` in app.yaml, on the app and every object of the model; `spec/zone.ts` (`localDate`, `dayStart`, `wallClock`, `fromWallClock`, `zonedIso`, `zoneProblem`); `nextRun(cron, after, zone)`; `ctx.today` in hooks and jobs; `alignReportMails`; list in the studio's app settings
- Next step uses: `zone.ts` through `@specdesk/spec/browser`; `defaultValue(f, now, zone)`; `fmtOf` (ui views.ts) formats in the zone already, the plain formats in views.ts, calendar.ts, `periodStart` and kpi ranges in dashboard.ts, datetime inputs (`form.utc`), table-editor, public-form, condition-editor and list.tsx do not
- Run: `npx vitest run packages/cli/src/timezone.test.ts packages/spec/src/zone.test.ts`
- Decision: D-240; step 01 split in two
- Open: until 01b the browser fills `today` of a new form in UTC; a date-only value for a datetime filter still means UTC midnight
