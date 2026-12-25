# Phase 24 — Deadlines and approvals (history)

## Steps

| Step | Status | Commit |
| --- | --- | --- |
| [01-excel-files](../steps/faz-24/01-excel-files.md) | moved to 25/01 | |
| [02-date-reminders](../steps/faz-24/02-date-reminders.md) | done | ed2ffab |
| [03a-locked-states](../steps/faz-24/03a-locked-states.md) | done | 774bbd6 |
| [03b-approvals](../steps/faz-24/03b-approvals.md) | done | f3e9447 |
| [03c-stand-ins](../steps/faz-24/03c-stand-ins.md) | done | 75b6a4a |
| [04-offline-drafts](../steps/faz-24/04-offline-drafts.md) | done | daaf4e4 |
| [05-calendar-feed](../steps/faz-24/05-calendar-feed.md) | done | e7c0254 |
| [06-phase-24-close](../steps/faz-24/06-phase-24-close.md) | done | 4eaa2b3 |

## Handoff notes

### faz-24/02 — done (ed2ffab)

- Has: object key `reminders` (spec schema.ts, `checkReminders` in load.ts, SD051; `checkNotify` of workflow.ts is shared), packages/core/src/data/reminders.ts (`sendReminders`, `remindersJob`, daily 06:10 app time), table `sd_core.reminders` (schema 17), `noticeUsers` in notify.ts, `memberView` in record-access.ts; studio section "Reminders" (reminders-editor.tsx); example purchase_order `late`
- Next step uses: `noticeUsers`, `memberView` (a record as one member sees it)
- Run: `npx vitest run packages/core/src/data/reminders.test.ts`
- Decision: D-252 (reminders on the object, once per record, rule and date, caught up for a week)
- Open: 24/01 (Excel) is still open, its branch needs DA020 and the next free decision number

### faz-24/03a — done (774bbd6)

- What exists: `workflow.locked: [states]` (spec, WF001), `isLocked` (spec/transitions.ts), DA019 through `refuseLocked` (core records.ts: update, delete), `locked` of the form view, studio "Locked in", text form, mcp line.
- For the next step: a transition out of a locked state may bring only its `require` fields (`unlock` write option); a ctx without roles (code of the app) still writes.
- Run: `npx vitest run packages/core/src/data/locked.test.ts`
- Decision: D-253. Example: purchase orders locked in approved, sent and received; cancelled ones stay open to edits.
- Open: none.

### faz-24/03b — done (f3e9447)

- What exists: `approvals` of a transition (spec/approvals.ts: `countApprovals`, `helps`; `approvalsNeeded`; WF011), core data/approvals.ts (`tally`, `giveApproval`, table `sd_core.approvals`, schema 18), `_approvals` in the answer, DV027, panel app/approvals.tsx, scripts/ui-approvals.mjs (nightly).
- For the next step: `tally(t, need, given, ctx)` decides who counts; `transitions()` gives blockers and counts for the form.
- Run: `node scripts/ui-approvals.mjs` (after build and build:app)
- Decision: D-254. An approval holds for one version of the record.
- Open: none.

### faz-24/03c — done (75b6a4a)

- What exists: core data/stand-ins.ts (`createStandIns`, `representedBy`, table `sd_core.stand_ins`, schema 19), `for` of `_transition` and `transitions()`, `ctx.behalf` → `behalf_of` in audit, approvals and timeline, `/_stand_in`, `myApprovals` (data/work.ts), app/away.tsx in My work.
- For the next step: nothing needed by 24/04.
- Run: `npx vitest run packages/core/src/data/stand-ins.test.ts`
- Decision: D-255. A stand-in runs transitions only; one person counts once, whoever acts for them.
- Open: My work looks at the 100 longest waiting records per object.

### faz-24/04 — done (daaf4e4)

- What exists: ui model/drafts.ts (`createDrafts`, `draftsView`; own IndexedDB store), app/drafts.tsx (`/_drafts`), `useDrafts` in offline.tsx, `?_draft=` of the new form; core `insert(..., { key })` with `madeBefore`, header `Idempotency-Key`, DA020.
- For the next step: nothing needed by 24/05.
- Run: `node scripts/ui-offline.mjs` (after build and build:app)
- Decision: D-256. Without a network only new records are written, never changes to records.
- Open: attachments cannot be added to a draft; a real phone is not tried.

### faz-24/05 — done (e7c0254)

- What exists: core platform/calendar-feeds.ts (`createCalendarFeeds`, table `sd_core.calendar_feeds`, schema 20, PL039/PL040), server calendar-feeds.ts (`toIcs`, `feedQueries`, `/_calendars`, public `/_calendar.ics?key=`), app/calendar-feed.tsx ("Subscribe").
- For the next step: a new public route goes into `PUBLIC_ROUTES` (auth.ts) with a limit of its own.
- Run: `npx vitest run packages/server/src/calendar-feeds.test.ts`
- Decision: D-257. What may no longer be read empties the calendar; a fault of the server is an error.
- Open: not tried with the real Google, Outlook or Apple programs.

### faz-24/06 — done (4eaa2b3)

- What exists: eval task `contract-deadline`, results after phase 24 (packages/evals/results/README.md), hint of SD013 for `currency`, steps of Phase 25.
- For the next step: the import (core data/import.ts, app/import) updates by a key and has a dry run; 25/02 adds the choice of columns and taking back.
- Run: `node packages/evals/dist/agent-cli.js prepare <task> <dir>`
- Decision: D-258 (Phase 25, "Moving in").
- Open: Excel files (25/01) wait for the user's permission for a library used by the tests; code on `wip/04-excel-files`. Captcha, penetration test, a real phone, release answers → user.
