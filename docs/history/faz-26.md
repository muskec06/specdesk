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
