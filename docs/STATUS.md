# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 01-two-step-sign-in
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-25-faz-25-faz-sonu.md](reports/2026-12-25-faz-25-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25

## Phases

| Phase | Name | Status |
| --- | --- | --- |
| 0 | Foundation (toolchain, spec v0, validator) | done |
| 1 | Data layer (spec → schema, CRUD) | done |
| 2 | API and authorization | done |
| 3 | UI core (shell, list, form) | done |
| 4 | View language (kanban, master-detail, dashboard, custom page) | done |
| 5 | Business logic (hooks, workflow, computed fields) | done |
| 6 | Agent tooling (MCP, scaffold, eval) | done |
| 7 | Low-code studio | done |
| 8 | Reports, print, files, i18n | done |
| 9 | Productization (Docker, docs, demo, packages) | done |
| 10 | Spec language v2 | done |
| 11 | Integrations | done |
| 12 | UI flexibility | done |
| 13 | Production hardening | done |
| 14 | Release 0.2 | done |
| 15 | Collaboration | done |
| 16 | Search and views | done |
| 17 | Third reference app | done |
| 18 | Mobile | done |
| 19 | Studio | done |
| 20 | People and daily use | done |
| 21 | Everyday records | done |
| 22 | Time and structure | done |
| 23 | Money and routine | done |
| 24 | Deadlines and approvals | done |
| 25 | Moving in | done |
| 26 | Safe and private | active |

## Phase 26 — Safe and private

| Step | Status | Commit |
| --- | --- | --- |
| [01-two-step-sign-in](steps/faz-26/01-two-step-sign-in.md) | pending | |
| [02-own-sessions](steps/faz-26/02-own-sessions.md) | pending | |
| [03-personal-data](steps/faz-26/03-personal-data.md) | pending | |
| [04-keeping-times](steps/faz-26/04-keeping-times.md) | pending | |
| [05-take-everything-out](steps/faz-26/05-take-everything-out.md) | pending | |
| [06-phase-26-close](steps/faz-26/06-phase-26-close.md) | pending | |

## Latest handoff notes

### faz-25/06 — done (e7eabd7)

- There: eval task `quote-by-email` and results after phase 25 (packages/evals/results/README.md), lines of `specdesk schema` for the organisation's details and `send`, hint of SD010 for `company.*`, steps of Phase 26; fixed: links to objects made from a sheet appeared before the app knew them.
- For the next step: sign-in is in core platform (users, sessions) and server/auth.ts; rate limits of the password sign-in are the model for codes.
- Run: `node packages/evals/dist/agent-cli.js prepare quote-by-email <dir>`
- Decision: D-265 (Phase 26, "Safe and private").
- Open: real Excel, a real mail provider, captcha, penetration test, a real phone, release (docs/RELEASE.md) → user.

### faz-25/05b — done (b381df5)

- There: proposal `operation: send` (core data/proposals.ts), approved alone and only with a signed-in session; MCP `data` with `op: send`; studio fields (`printSendOps`, "Then send" of a transition).
- For the next step: PLANNED in studio-coverage.test.ts is empty again; `specdesk schema` budgets are tight.
- Run: `npx vitest run packages/cli/src/send.test.ts packages/ui/src/app/{proposals,studio-coverage}.test.*`
- Decision: the approver sends as themselves, with their rights and daily limit.
- Open: a proposal says nothing about an address that changed since it was made; the person reads it.

### faz-25/05a — done (b381df5)

- There: `send: {to, subject, text}` on print views and `send: <print>` on transitions (WF012), `core/notify/sendings.ts` (`createSendings().send`, `checkMessage`; table `sd_core.sendings`, schema 24), `POST /<object>/<id>/_send`, `ui/app/send.tsx` (`SendDialog`), timeline entry `sent`, `render --text …/send`.
- For the next step: `services.sendings`, `proposedMessage`, `sendViews` (ui/model/send.ts).
- Run: `npx vitest run packages/cli/src/send.test.ts packages/ui/src/app/send.test.tsx`
- Decision: D-264 (a signed-in person who read it; 5 addresses, 50 messages a day; API keys cannot).
- Open: a transition with `send` runs before the window: closing it leaves the state changed; not tried with a real mail provider.

## Tried and dropped
- (none)
