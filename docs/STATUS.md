# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 01a-rules-between-fields
**Report counter:** 0 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-25-faz-28-faz-sonu.md](reports/2026-12-25-faz-28-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28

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
| 26 | Safe and private | done |
| 27 | Ready for 0.3 | done |
| 28 | Fewer hooks | done |
| 29 | Values that stay right | active |

## Phase 29 — Values that stay right

| Step | Status | Commit |
| --- | --- | --- |
| [01a-rules-between-fields](steps/faz-29/01a-rules-between-fields.md) | pending | |
| [01b-rules-in-the-studio](steps/faz-29/01b-rules-in-the-studio.md) | pending | |
| [02-copies-that-follow](steps/faz-29/02-copies-that-follow.md) | pending | |
| [03-names-over-links](steps/faz-29/03-names-over-links.md) | pending | |
| [04-loose-ends](steps/faz-29/04-loose-ends.md) | pending | |
| [05-phase-29-close](steps/faz-29/05-phase-29-close.md) | pending | |

## Latest handoff notes

### faz-28/05 — done (154f053)

- What: security review with five fixes (`VISITORS_SHARE`, `VISITOR_MAILS_PER_ADDRESS` in core/notify/emails.ts; `recount(…, who)`; SD052 on public choices), the training build again (22/22 twice, hook functions 4 and 1 instead of 7 and 5), report, plan of phase 29.
- For the next step: both apps needed a hook for "ends after it starts" only because formulas cannot refuse with their own words.
- Run: `node packages/evals/dist/agent-cli.js prepare packages/evals/builds/training.yaml <dir>`
- Decision: D-282; the bench of keeping times has a limit of 500 ms.
- Open: a purge that lowers a sum below its `min` stops its batch; many printed emails of one organisation may delay others; the keyboard walk had a race, now fixed.

### faz-28/04 — done (1e8aeba)

- What: ui/model/say-error.ts (`sayProblems`, `sayProblem`, `sayIssue`, `sayErrorLine`, `sayNotice`, `sayStored`): words by code, in both languages, with the labels of the app; every screen of people uses them, blocked buttons and the bell too.
- For the next step: a new platform code needs a rule there, or `plain-words.test.ts` fails; it also scans the screens for raw messages.
- Run: `pnpm vitest run packages/ui/src/node/plain-words.test.ts`
- Decision: D-281 (put in words in the browser; server and `render --text` keep `CODE message`).
- Open: the start bundle is at 262.0 of 265 KB; a hook's message is in one language; emails with notifications still have the server's English titles.

### faz-28/03 — done (69b3535)

- What: `offer: {<link>: {where, show}}` on forms (spec/public-forms.ts, `offerRefusal`), server/forms.ts (`choicesOf`, `offerFilter`, one answer DV013 per refused pick), `WriteOptions.offers`, public page `Pick` with `choiceText`, studio `Offer`; eval task `public-choice`.
- For the next step: the page says DV013 in words (`public.gone`); the 28/05 brief in evals/builds/training.yaml now asks for the list.
- Run: `pnpm vitest run packages/server/src/forms.test.ts packages/ui/src/app/public-form.test.tsx`
- Decision: D-280 (the list is read as the app, the role still only creates; checked again inside the insert).
- Open: a `where` alone does not stop two at once, a `min` on a count does (docs/site/forms.md); an agent that rewrites app.yaml as a whole loses its label without a word (seen in three runs): a note from `spec_write` would help.

## Tried and dropped
- (none)
