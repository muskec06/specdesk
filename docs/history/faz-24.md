# faz-24: handoff notes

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
