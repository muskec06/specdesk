# faz-29: handoff notes

### faz-29/01a — done (6e787f1)

- What: `checks` on an object (spec/checks.ts `brokenChecks`, `checkText`; rule-check.ts SD056), asked in records.ts `askRules` (DV029), live in `formView`, on public forms (`rules`), counted by `db plan` (`countBrokenChecks`); sample data keeps them.
- Next uses: `CheckRule {name, must, message, field}`; model 01b on emails-editor.tsx and `followEmails`; take `object.checks` out of PLANNED in studio-coverage.test.ts.
- Run: `npx vitest run packages/core/src/data/checks.test.ts`
- Decision: D-283. The training app of 28/05 runs without its time hook; inventory lost its only hook. Haiku: first wording 2 of 3 (two wrote a hook), second 3 of 3 without one.
- Fixed on the way: a `required` workflow field refused every insert; a day compares with a time by the app's zone.
- Open: counts that change on a parent do not ask its rules (use `min`); start bundle 262.7 of 265 KB.

### faz-29/01b — done (bcb5b7e)

- What: "Rules between fields" on the object's page (ui/app/checks-editor.tsx, ui/model/check-editor.ts: `rulesOf`, `ruleOps`, `followRules`); `POST /_studio/broken` counts for the own organisation (`countBrokenChecks` with object, tenantId, max 20,000); `render --text /studio/object/<name>` lists the rules.
- Next uses: `followRules(rules, ops)` as a pattern for what follows a renamed field.
- Run: `npx vitest run packages/ui/src/app/checks-editor.test.tsx`
- Fixed on the way: every text box of the studio showed its old value after an edit (`version` of studio-draft.tsx changed before the text did). A check box turns when the edit is checked, not at the click, as before.
- Decision: "from sheets" is a part of its own (lazy), for the studio budget: 99.4 of 100 KB.
- Open: formulas of computed fields do not follow a renamed field yet; the check says where.

### faz-29/02 — done (1150e45)

- What: `live: true` beside `fetch` (spec/copies.ts `liveCopies`, `copiesOver`, SD057); core/data/copies.ts: `fillCopies` on a save, `follow` after one, `writeCopies` in batches of 1000; the migration fills them (`recomputeOrder`: a changed formula also reaches copies and sums over it).
- Next uses: `publishMany` (live.ts) for many records changed at once; `refuseLimit` (rollups.ts).
- Run: `npx vitest run packages/core/src/data/copies.test.ts`
- Decision: D-284. 10,001 bookings follow in 1.4 s. Haiku: 2 of 3 passed, all three told name and price apart; Sonnet's training app runs without its three copy hooks.
- Open: a locked record keeps an old name in its copy (wanted); none in table rows; start bundle 262.9 of 265, studio 99.4 of 100 KB.

### faz-29/03a — done (d3b5668)

- What: fields over links by path in report `group_by`, prints and `offer.show`: spec/far.ts (`farField`, `nearOrFar`, `fillFar`), `farRef` in views.ts, core/data/far.ts (`joinFar`), ui `withFar` (views.ts), studio `farRows` (object-editor.ts).
- Next uses: `withFar(source, model, def, docs, paths)` for list, board and calendar; `joinFar` is in `aggregate` already, only `parseAggregate` refuses a path; `farRef(s)` for the checks.
- Run: `npx vitest run packages/spec/src/far.test.ts packages/ui/src/node/far.test.ts`
- Decision: D-285. The step was split; lists, calendars, charts, emails and the two acceptance apps are 03b.
- Fixed on the way: a screen with a link to an object the reader's role may not read did not open.
- Open: studio bundle 99.8 of 100 KB: make room first in 03b. A report row grouped over a link leads to no list. Do not run scripts/progress.py beside the tests: it starts them all.
