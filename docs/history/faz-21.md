# Phase 21 — Everyday records (history)

## Steps

| Step | Status | Commit |
| --- | --- | --- |
| [01-copy-a-record](../steps/faz-21/01-copy-a-record.md) | done | 6a04367 |
| [01b-look-base](../steps/faz-21/01b-look-base.md) | done | 0fd1d37 |
| [01c-look-records](../steps/faz-21/01c-look-records.md) | done | e3095b0 |
| [01d-look-dashboard](../steps/faz-21/01d-look-dashboard.md) | done | 4144010 |
| [02a-trash-api](../steps/faz-21/02a-trash-api.md) | done | fbd9e1d |
| [02b-trash-ui](../steps/faz-21/02b-trash-ui.md) | done | beda287 |
| [03-reports-by-mail](../steps/faz-21/03-reports-by-mail.md) | done | 0e9ac93 |
| [03b-security-review](../steps/faz-21/03b-security-review.md) | done | 33ce676 |
| [04a-form-api](../steps/faz-21/04a-form-api.md) | done | 588cb45 |
| [04b-form-screen](../steps/faz-21/04b-form-screen.md) | done | ba6df0b |
| [04c-load-test](../steps/faz-21/04c-load-test.md) | done | a39ed41 |
| [04d-form-studio](../steps/faz-21/04d-form-studio.md) | done | 753c2c5 |
| [05-studio-leftovers](../steps/faz-21/05-studio-leftovers.md) | done | 966b784 |
| [06-phase-21-close](../steps/faz-21/06-phase-21-close.md) | done | c4ed19a |

## Handoff notes

### faz-21/01 — done (6a04367)

- Has: `copyValues`, `formStart`, `copyHref`, `CopyOrigin` (ui model/views.ts); `loadFormData`/`loadFormView` take a `FormStart` ({prefill, copy}); `typing` (app/keys.ts); "Copy" on form, list row bar, key C, palette; `render --text "/<object>/new?_copy=<id|@n>"`.
- Next step uses: the `remove` path in app/form.tsx and `runBulk` (views.ts) for "Undo"; delete and `deleted_at` in core data/records.ts (~1208); sizes 257.9 / 330.2 KB of 300 / 340.
- Run: `npx vitest run packages/ui/src/node/views.test.ts packages/ui/src/app/form.test.tsx`; `node scripts/ui-smoke.mjs`
- Decision: D-223 (what a copy leaves out; no server call)
- Open: a value that is empty in the original gets the field's default in the copy, as in any new form

### faz-21/01b — done (0fd1d37)

- Has: accent sidebar (packages/spec/src/theme.ts `navTokens`, `theme.sidebar: light`), `sd-card`/`sd-raised`/`sd-solid`/`shadow-pop` in tokens.css, `BrandMark` (components/logo.tsx), account at the foot of the menu (shell.tsx), two-part sign-in (auth-page.tsx)
- Next step uses: `sd-card` for every surface, tones of statuses (`tone` in the model), form.tsx header, list.tsx, kanban cards
- Run: `node scripts/ui-visual.mjs` (pictures in visual-out/)
- Decision: D-224
- Open: 332 of 340 KB used, so 01c and 01d have about 8 KB; the user has yet to say whether the direction is right

### faz-21/01c — done (e3095b0)

- Has: `FormViewModel.reading` and `summary` (model/views.ts `summaryOf`), Edit and `Summary` in form.tsx, `CardBody` in board.tsx, column `sum` (model/board.ts), `ctx.tone()` for components
- Next step uses: `sd-card`, `tonesOf`, charts.tsx, dashboard.tsx, model/dashboard.ts
- Run: `node scripts/ui-visual.mjs` (pictures in visual-out/)
- Decision: D-225
- Open: date inputs still show the browser's own format; 333 of 340 KB used, so 01d has about 6 KB

### faz-21/01d — done (4144010)

- Has: `KpiModel.trend` and `news`, `gridRows`/`shareRows` (model/dashboard.ts), `Trend`, `Legend` and the donut total (app/charts.tsx), `.sd-band` (tokens.css), `better: up|down` on kpi and compare
- Next step uses: nothing of this; 02 starts from its own file
- Run: `node scripts/ui-visual.mjs --only dashboard`
- Decision: D-226 (compare is gray without `better`)
- Open: 334 of 340 KB used; steps 02–05 add screens, so the first of them that passes the budget has to trim or decide

### faz-21/02a — done (fbd9e1d)

- Has: `records.restore`, `list({deleted: true})` (core data/records.ts), `purgeDeleted`/`purgeJob` (data/trash.ts), `keep_deleted` in app.yaml, hook `after_restore`, audit action and timeline kind `restore`
- Next step uses: `GET /<object>/_deleted` (list filters; rows with `deleted_at`, `deleted_by` = user id), `POST /<object>/<id>/_restore` → the record, or 422 with DV023/DV024 issues; live event action `restore`
- Run: `npx vitest run packages/server/src/trash.test.ts` (also on PostgreSQL with SPECDESK_TEST_DATABASE_URL)
- Decision: D-227 (files stay with a deleted record; restored as it was)
- Open: two deleted records that link to each other are never purged; `serve --demo` runs no jobs; 334 of 340 KB used, 02b must trim first

### faz-21/02b — done (beda287, c0283d2)

- Has: `UndoProvider`/`useUndo` (ui app/undo.tsx), `/<object>/_deleted` (app/trash.tsx, model/trash.ts `loadDeleted`, `restoreProblems`), source `deleted`/`restore`, `renderDeleted`, `keep_deleted` in the studio's app settings
- Next step uses: nothing from here; UI code is at 333.2 of 340 KB, so trim before adding screens
- Run: `npx vitest run packages/ui/src/app/trash.test.tsx`
- Decision: D-228 (the notice has no timer; text renderers only from `@specdesk/ui/node`)
- Open: an undo of many records restores one at a time; the Deleted list has search but no filters

### faz-21/03 — done (0e9ac93)

- Has: `createReportMails`, `queueReportMails`, `reportMailsJob` (core notify/report-mails.ts), `outbox.html` and `MailMessage.html`, routes `/_report_mails` (server report-mails.ts), `reportMail` (ui text/report-mail.ts), `reportBuilder` (cli), "Email me" (ui app/report-mail.tsx), `me.mail`
- Next step uses: `me.mail` and the outbox with HTML for confirmations; UI code is at 334.8 of 340 KB, so trim or load apart
- Run: `npx vitest run packages/cli/src/report-mails.test.ts` (also on PostgreSQL)
- Decision: D-229 (own subscriptions, 05:00 UTC, numbers leave the outbox once sent)
- Open: the hour is fixed and UTC; the window shows "filtered", not the filter itself; no "Email me" in `--demo`

### faz-21/03b — done (33ce676, fa20338)

- Has: `withinLimits` (core data/permissions.ts), `signedIn` (server auth.ts), `readableNotices` (data/notices.ts), locked `openOne` (proposals.ts), `storedLinks`/`readOf` (records.ts), `seenObject` (app.ts); attacks in server security.test.ts and security-rows.test.ts
- Next step uses: the public role of a form gets no session and no key; `signedIn`, the limiters in auth.ts/demo.ts; add its attacks to security-rows.test.ts
- Run: `npx vitest run packages/server/src/security` (rows also on PostgreSQL)
- Decision: D-230, D-231 (with the accepted risks)
- Open: load test planned as 04c; a review by people from outside is still missing; UI code 334.9 of 340 KB

### faz-21/04a — done (588cb45)

- Has: `forms` in app.yaml (spec `public-forms.ts`, FM001–FM004; `PublicFormDef`), `server/forms.ts` (`formRoutes`, `FORM_LIMITS`), `FileService.insert` (record and files at once), `forms.contact` in the helpdesk, docs/site/forms.md
- Next step uses: `GET /api/v1/_forms/<name>?tenant=` → label, intro, thanks, fields, trap, limits; `POST` JSON or multipart (`_values` + files); 422 issues carry the bare field name; 429 AP008 with Retry-After
- Run: `npx vitest run packages/server/src/forms.test.ts packages/spec/src/public-forms.test.ts`
- Decision: D-232 (create-only role, silent answers), D-233 (linear checks of typed values)
- Open: no captcha (outside service); many addresses can use up a form's 500 per hour; the page `/f/<name>` and the studio come in 04b, with about 5 KB left in the UI budget

### faz-21/04b — done (ba6df0b)

- Has: `/f/<name>` (`app/public-form.tsx`, own route outside `Root`, lazy), `source.form`/`sendForm`, `FilePicker` + `fileProblem` shared with file-field.tsx, `renderPublicForm`, `formInfo` (server), palette command, `scripts/ui-form.mjs` (nightly)
- Next step uses: 04c `packages/cli` serve on PostgreSQL; 04d `app.forms` in the model and `formInfo` for a preview
- Run: `node scripts/ui-form.mjs` (after build and build:app); `npx vitest run packages/ui/src/app/public-form.test.tsx`
- Decision: the studio part became 04d: about 1 KB is left of the UI's 340 KB, so room comes first
- Open: a form shows the labels of the object's fields ("Sender" instead of "Your name"); a visitor who loses the network after sending may send twice

### faz-21/04c — done (a39ed41)

- Has: `scripts/load.mjs` (nightly bench job, report only), index `<table>_newest_idx` (`schema/physical.ts`), `LIVE_GAP` + `batcher(flush, ms, gap)` (`ui/src/model/live.ts`), `WriteOptions.latest`, `ctx.records.update` without `version`; numbers in docs/site/deploy.md
- Next step uses: 04d nothing of it; the UI total is 338.7 of 340 KB
- Run: `DATABASE_URL=postgres://... node scripts/load.mjs` (empty database, about 5 minutes)
- Decision: D-234 (index, gap), D-235 (hook updates)
- Open: the row count of a long list is now its main cost (about 20 ms at 100k); all screens refetch together on the first change after a quiet time (slowest answer 1.3 s at 200 people)

### faz-21/04d — done (753c2c5)

- Has: `app/form-editor.tsx` + `model/form-editor.ts` (`formRows`, `newFormSteps`, ops), `spec/form-fields.ts` (`formRefusal`, `neededFields`, shared by `check` and the studio), `labels` of a form, studio item `app/forms`
- Next step uses: `useStudioDraft` and `FieldList` (`extra`); fields come from the running model, so a new object needs Apply before it can have a form (05 may lift this)
- Run: `npx vitest run packages/ui/src/app/form-editor.test.tsx`; `node scripts/ui-studio.mjs`
- Decision: D-236 (UI size: start 280, app 290, studio 80 KB)
- Open: if the last of the three writes of a new form fails, the role stays (harmless; the next try uses it)

### faz-21/05 — done (966b784)

- Has: `GET /_studio/model` (server studio.ts, cli studio.ts), `useSpecModel` (ui studio-draft.tsx) in every editor; `link-rows.tsx` (`TargetSelect`, `AddLink`, `LinkRows`), picture rows, file types and sample lines; `setPlainLang`, `textMap`, `plainText` (ui object-editor.ts)
- Next step uses: `TEXT_FORMS` and `PLAIN_INPUTS` in studio-coverage.test.ts (every typed form with its reason); studio 82 actions of 85, without an Apply before the views
- Run: `node scripts/ui-studio.mjs`
- Decision: D-237 (a plain text is in the app's first language), D-238 (editors choose from the saved spec)
- Open: the field table of the object editor is wider than its card at 1280 px; no findings of step 20/06 were left

### faz-21/06 — done (c4ed19a)

- Has: eval task `public-form`, results after phase 21 (evals/results/README.md); FM004 hint with the lines to write (spec public-forms.ts); steps of Phase 22
- Next step uses: `today()` and date defaults (core), `FormatOptions.timeZone` (ui model/format.ts, UTC now), report mail hour and job cron in UTC; platform schema 14
- Run: `node packages/evals/dist/agent-cli.js prepare <task> <dir>`
- Decision: D-239 (Phase 22: time zone, studio look and real preview, tree, Gantt)
- Open: a new role is refused in whichever file is written first (one lost call per run); the agent guide has 3 of 4096 bytes left; real phone, captcha, penetration test, release answers → user
