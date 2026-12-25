# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 01b-messages-in-the-studio
**Report counter:** 1 completed steps (interim report at 4; phase report at phase end)
**Last report:** [reports/2026-12-25-faz-27-faz-sonu.md](reports/2026-12-25-faz-27-faz-sonu.md)
**Completed phases:** 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27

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
| 28 | Fewer hooks | active |

## Phase 28 — Fewer hooks

| Step | Status | Commit |
| --- | --- | --- |
| [01a-messages-by-themselves](steps/faz-28/01a-messages-by-themselves.md) | done | 920c5e4 |
| [01b-messages-in-the-studio](steps/faz-28/01b-messages-in-the-studio.md) | pending | |
| [02-linked-records](steps/faz-28/02-linked-records.md) | pending | |
| [03-public-choices](steps/faz-28/03-public-choices.md) | pending | |
| [04-plain-words](steps/faz-28/04-plain-words.md) | pending | |
| [05-phase-28-close](steps/faz-28/05-phase-28-close.md) | pending | |

## Latest handoff notes

### faz-28/01a — done (920c5e4)

- What: `emails` on an object (spec/emails.ts, email-check.ts, SD054); core/notify/emails.ts (`queueEmails` in the write, `writeDueEmails` in the mail loop, `createEmailRules`); cli/emails.ts `emailWriter`; `/admin/emails`; schema 31; `EMAILS_PER_HOUR`.
- For the next step: `fillMessage` (ui/model/send.ts) writes a text for a record; `emailRefs`; `object.emails` is in PLANNED of studio-coverage.test.ts; reminders-editor.tsx is the model for the editor.
- Run: `pnpm vitest run packages/cli/src/emails.test.ts packages/core/src/notify/emails.test.ts`
- Decision: D-277 (an admin turns each on, a changed one stops, 100 an hour, the others wait).
- Open: emails go in the app's first language only; on a public form `on: create` writes to any address typed there (said in the docs).
- Nightly: red twice, only the bench of the list of keeping times (209–238 ms, target 200) on runners where every measure was about 1.5 times slower; the version before and this one measure the same side by side (148 and 146 ms). That measure has little room: make it quicker in 28/05 if it stays red.

### faz-27/06 — done (70ba83e)

- What: version 0.3.0 everywhere (release candidate), docs/RELEASE.md with five decisions and a recommendation each, phase report, steps of Phase 28.
- For the next step: `packages/evals/builds/training.yaml` is the measure of Phase 28: the app should need fewer hooks.
- Run: Actions → release (dry run on main); `scripts/e2e-release.sh` where Docker is.
- Decision: D-276.
- Open: the release decisions and trials outside → user.

### faz-27/05 — done (b616eaf)

- What: a Sonnet and a Haiku subagent built `builds/training.yaml` (one page) from nothing: both 22/22 checks, 113 and 66 calls; both apps looked at in the browser. Numbers: docs/reports/2026-12-25-faz-27-acceptance.md.
- Fixed on the way: `model/say-error.ts` (forms speak plain EN/TR instead of `DV001 …`), arrows enter a list from the page, `page:home` not twice in the menu, hints for a two-link `fetch` and a linked field in a row rule.
- Text output and the API keep the codes; only screens say it differently.
- Open: messages in calendar, Gantt and file fields still show codes; wishes of both models are in the report.

## Tried and dropped
- (none)
