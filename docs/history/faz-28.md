# faz-28: handoff notes

### faz-28/01a — done (920c5e4)

- What: `emails` on an object (spec/emails.ts, email-check.ts, SD054); core/notify/emails.ts (`queueEmails` in the write, `writeDueEmails` in the mail loop, `createEmailRules`); cli/emails.ts `emailWriter`; `/admin/emails`; schema 31; `EMAILS_PER_HOUR`.
- For the next step: `fillMessage` (ui/model/send.ts) writes a text for a record; `emailRefs`; `object.emails` is in PLANNED of studio-coverage.test.ts; reminders-editor.tsx is the model for the editor.
- Run: `pnpm vitest run packages/cli/src/emails.test.ts packages/core/src/notify/emails.test.ts`
- Decision: D-277 (an admin turns each on, a changed one stops, 100 an hour, the others wait).
- Open: emails go in the app's first language only; on a public form `on: create` writes to any address typed there (said in the docs).
- Nightly: red twice, only the bench of the list of keeping times (209–238 ms, target 200) on runners where every measure was about 1.5 times slower; the version before and this one measure the same side by side (148 and 146 ms). That measure has little room: make it quicker in 28/05 if it stays red.
