# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** 03a-values-over-links
**Report counter:** 3 completed steps (interim report at 4; phase report at phase end)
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
| [01a-rules-between-fields](steps/faz-29/01a-rules-between-fields.md) | done | 6e787f1 |
| [01b-rules-in-the-studio](steps/faz-29/01b-rules-in-the-studio.md) | done | bcb5b7e |
| [02-copies-that-follow](steps/faz-29/02-copies-that-follow.md) | done | 1150e45 |
| [03a-values-over-links](steps/faz-29/03a-values-over-links.md) | pending | |
| [03b-names-in-lists](steps/faz-29/03b-names-in-lists.md) | pending | |
| [04-loose-ends](steps/faz-29/04-loose-ends.md) | pending | |
| [05-phase-29-close](steps/faz-29/05-phase-29-close.md) | pending | |

## Latest handoff notes

### faz-29/02 — done (1150e45)

- What: `live: true` beside `fetch` (spec/copies.ts `liveCopies`, `copiesOver`, SD057); core/data/copies.ts: `fillCopies` on a save, `follow` after one, `writeCopies` in batches of 1000; the migration fills them (`recomputeOrder`: a changed formula also reaches copies and sums over it).
- Next uses: `publishMany` (live.ts) for many records changed at once; `refuseLimit` (rollups.ts).
- Run: `npx vitest run packages/core/src/data/copies.test.ts`
- Decision: D-284. 10,001 bookings follow in 1.4 s. Haiku: 2 of 3 passed, all three told name and price apart; Sonnet's training app runs without its three copy hooks.
- Open: a locked record keeps an old name in its copy (wanted); none in table rows; start bundle 262.9 of 265, studio 99.4 of 100 KB.

### faz-29/01b — done (bcb5b7e)

- What: "Rules between fields" on the object's page (ui/app/checks-editor.tsx, ui/model/check-editor.ts: `rulesOf`, `ruleOps`, `followRules`); `POST /_studio/broken` counts for the own organisation (`countBrokenChecks` with object, tenantId, max 20,000); `render --text /studio/object/<name>` lists the rules.
- Next uses: `followRules(rules, ops)` as a pattern for what follows a renamed field.
- Run: `npx vitest run packages/ui/src/app/checks-editor.test.tsx`
- Fixed on the way: every text box of the studio showed its old value after an edit (`version` of studio-draft.tsx changed before the text did). A check box turns when the edit is checked, not at the click, as before.
- Decision: "from sheets" is a part of its own (lazy), for the studio budget: 99.4 of 100 KB.
- Open: formulas of computed fields do not follow a renamed field yet; the check says where.

### faz-29/01a — done (6e787f1)

- What: `checks` on an object (spec/checks.ts `brokenChecks`, `checkText`; rule-check.ts SD056), asked in records.ts `askRules` (DV029), live in `formView`, on public forms (`rules`), counted by `db plan` (`countBrokenChecks`); sample data keeps them.
- Next uses: `CheckRule {name, must, message, field}`; model 01b on emails-editor.tsx and `followEmails`; take `object.checks` out of PLANNED in studio-coverage.test.ts.
- Run: `npx vitest run packages/core/src/data/checks.test.ts`
- Decision: D-283. The training app of 28/05 runs without its time hook; inventory lost its only hook. Haiku: first wording 2 of 3 (two wrote a hook), second 3 of 3 without one.
- Fixed on the way: a `required` workflow field refused every insert; a day compares with a time by the app's zone.
- Open: counts that change on a parent do not ask its rules (use `min`); start bundle 262.7 of 265 KB.

## Tried and dropped
- (none)
