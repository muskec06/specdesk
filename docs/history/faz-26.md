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
