# faz-26: handoff notes

### faz-26/01a, 01b — done (80b2c3c)

- There: core platform/second-step.ts (`createSecondStep`), server/second-step.ts (`/_auth/second-step`, `/_admin/second-step`, AU015–AU017), ui `/_account`, set-up alone on the screen when asked for, code at sign-in, rules on the people screen; model/qr.ts draws the QR picture in the browser.
- For the next step: `lookup` in service.ts knows a session (`tokens.sso`); texts of the account page in i18n-account.ts, loaded on demand.
- Run: `node scripts/ui-second-step.mjs` (nightly)
- Decision: D-266. The sign-in page now starts in the browser's language.
- Open: not tried with a real authenticator app on a phone (codes checked by a second implementation, the picture by two readers).

### faz-26/02 — done (d6aa7ba)

- There: core platform/sessions.ts (`createSessions`: list, end, endOthers, changePassword, events), server/account.ts (`/_auth/account`, `/_auth/sessions`, `/_auth/me/password`, `/_admin/sign-in`), ui app/account.tsx, account-events.tsx, sign-in-rules.tsx; schema 26.
- For the next step: `signedIn(req, …)` keeps API keys out; `t` from i18n-account.ts holds texts of lazy admin screens; `source.account` pattern in model/source.ts.
- Run: `npx vitest run packages/server/src/account.test.ts packages/ui/src/app/account.test.tsx`
- Decision: D-267.
- Open: the email about a new browser was not tried with a real mail provider.

### faz-26/03a — done (094e97b)

- There: `personal: true` on fields (spec, studio, reference); core data/personal.ts (`createPersonalData`: fields, find, takeOut; `personalFields`), server/personal.ts (`/_admin/personal`, `/find`, `/take-out`), ui app/personal.tsx (`/admin/personal`); marks in examples/helpdesk.
- For the next step: `find` tells where each hit is (`record`, `history`, `comments`, `messages`); `PERSONAL_AUDIT` rows name no person; files of a record: `filesOf`/`fileKey`, see data/trash.ts for all tables that hold a record's texts.
- Run: `npx vitest run packages/core/src/data/personal.test.ts packages/server/src/personal.test.ts packages/ui/src/app/personal.test.tsx`
- Decision: D-268.
- Open: proposals, notifications and emails without a record (reports, invitations) are not searched; 03b has to look at them. purchasing, inventory and quotes have no marks yet.

### faz-26/03b — done (d114589)

- There: core data/erase.ts (`createEraser(db, model, files).erase(who, q, picked, { preview })`, `erasedValue(field, rowId)`), spec personal.ts (`personalFields`, `checkPersonalCopies` → warning SD052), `POST /_admin/personal/erase` (writes only with `again`), dialog in ui app/personal.tsx; audit action and timeline kind `erase` (schema 27); proposals are searched too; marks in packages-apps/contacts.
- For the next step: 04 can erase by record rather than by words: the inner `erase` overwrites a group only when it names the person, so it needs a way to say "all marked fields"; data/trash.ts is the model for a daily job in small parts.
- Run: `npx vitest run packages/core/src/data/erase.test.ts packages/server/src/personal.test.ts`
- Decision: D-269.
- Open: accounts are not erased (deactivated on the people screen only); a field renamed more than once keeps older history keys; emails without a record (invitations, reports) and saved filters are not searched.

### faz-26/04 — done (6591b61)

- There: `keep: { after, for, then: erase|delete, where }` (spec keep.ts `keepCutoff`, SD053), core data/keeping.ts (`createKeeping(db, model, files)` → `list(tenantId)`, `set(who, object, on, rule)`, `run(now)`; `keepingJob`, 03:10 UTC), `sd_core.keeping` (schema 28), `GET|PUT /_admin/keeping[/:object]` (PL046), ui app/keeping.tsx on Personal data, studio keep-editor.tsx, `specdesk admin keeping <app>`.
- For the next step: `purgeBatch`, `linkedFrom` in data/trash.ts; `eraser.eraseRecord(tenantId, object, id, still)`.
- Run: `npx vitest run packages/core/src/data/keeping.test.ts` (nightly also on PostgreSQL).
- Decision: D-270 (an admin turns it on; a changed rule stops). The budget of `specdesk schema` is 4430 now.
- Open: the list counts with a full scan of the object; deleted records keep an audit line without values.

## Phase 26 — Safe and private

| Step | Status | Commit |
| --- | --- | --- |
| [01a-two-step-sign-in](../steps/faz-26/01a-two-step-sign-in.md) | done | 0ff2279 |
| [01b-two-step-screens](../steps/faz-26/01b-two-step-screens.md) | done | 80b2c3c |
| [02-own-sessions](../steps/faz-26/02-own-sessions.md) | done | d6aa7ba |
| [03a-personal-data](../steps/faz-26/03a-personal-data.md) | done | 094e97b |
| [03b-erase-personal-data](../steps/faz-26/03b-erase-personal-data.md) | done | d114589 |
| [04-keeping-times](../steps/faz-26/04-keeping-times.md) | done | 6591b61 |
| [05a-take-everything-out](../steps/faz-26/05a-take-everything-out.md) | done | 202eb58 |
| [05b-take-out-screen](../steps/faz-26/05b-take-out-screen.md) | done | 4ac7e2f |
| [06-phase-26-close](../steps/faz-26/06-phase-26-close.md) | done | 4ac7e2f |

### faz-26/05a — done (202eb58)

- What exists: core backup/organisation.ts (`takeOrganisationOut(db, model, tenantId, out, {files, app})`, `restoreFolderFiles`), spec app-files.ts (`appFiles(dir)`), zip64 in xlsx/zip.ts; `specdesk admin take-out | restore | set-password`.
- For the next step: `takeOrganisationOut` writes to any stream and takes an AbortSignal; a new sd_core table must be named in ORGANISATION_TABLES or ORGANISATION_LEFT_OUT.
- Run: `npx vitest run packages/core/src/backup`
- Decision: D-271. Fixed on the way: restored backups had lost their name counters.
- Open: a ZIP entry that starts beyond 4 GB was not tried; restore reads the whole backup into memory.

### faz-26/05b — done (4ac7e2f)

- What exists: core backup/take-outs.ts (`createTakeOuts`, `takeOutsJob`; table `sd_core.take_outs`, schema 29), `FileStore.putStream/getStream`, server take-outs.ts (`/_admin/take-out…`), ui app/take-out.tsx; server confirm.ts (`needConfirmed`: AU018 on routes that give access, `/_auth/confirm`), ui app/confirm.tsx (the HTTP source asks and sends the request again).
- For the next step: a new route that gives somebody access belongs into `CONFIRMED` in server/confirm.ts.
- Run: `npx vitest run packages/server/src/take-outs.test.ts packages/server/src/confirm.test.ts`; `node scripts/ui-second-step.mjs`
- Decision: D-272, D-273. The second came from the security review planned for step 06, done here.
- Open: with PGlite others wait while the file is made.

### faz-26/06 — done (4ac7e2f)

- What exists: security review of the phase (6 findings: 5 fixed in 05b, 1 in the docs), eval task `personal-keeping` with results, phase report, steps of Phase 27.
- For the next step: `packages/core/src/migrate/upgrade.test.ts` is the model of an upgrade test with a real old database.
- Run: `node packages/evals/dist/agent-cli.js prepare personal-keeping <dir>`
- Decision: D-274 (Phase 27, "Ready for 0.3").
- Open: a real authenticator app, Excel, mail provider, captcha, outside penetration test, release decisions (docs/RELEASE.md) → user.
