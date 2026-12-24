# faz-24: handoff notes

### faz-24/02 — done (ed2ffab)

- Has: object key `reminders` (spec schema.ts, `checkReminders` in load.ts, SD051; `checkNotify` of workflow.ts is shared), packages/core/src/data/reminders.ts (`sendReminders`, `remindersJob`, daily 06:10 app time), table `sd_core.reminders` (schema 17), `noticeUsers` in notify.ts, `memberView` in record-access.ts; studio section "Reminders" (reminders-editor.tsx); example purchase_order `late`
- Next step uses: `noticeUsers`, `memberView` (a record as one member sees it)
- Run: `npx vitest run packages/core/src/data/reminders.test.ts`
- Decision: D-252 (reminders on the object, once per record, rule and date, caught up for a week)
- Open: 24/01 (Excel) is still open, its branch needs DA020 and the next free decision number
