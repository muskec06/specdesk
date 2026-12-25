# faz-26: handoff notes

### faz-26/01a, 01b — done (80b2c3c)

- There: core platform/second-step.ts (`createSecondStep`), server/second-step.ts (`/_auth/second-step`, `/_admin/second-step`, AU015–AU017), ui `/_account`, set-up alone on the screen when asked for, code at sign-in, rules on the people screen; model/qr.ts draws the QR picture in the browser.
- For the next step: `lookup` in service.ts knows a session (`tokens.sso`); texts of the account page in i18n-account.ts, loaded on demand.
- Run: `node scripts/ui-second-step.mjs` (nightly)
- Decision: D-266. The sign-in page now starts in the browser's language.
- Open: not tried with a real authenticator app on a phone (codes checked by a second implementation, the picture by two readers).
