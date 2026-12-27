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

### faz-29/03b — done (f893501)

- What: `farRefs` for list, tree and related columns, cards and calendar `show`; `fieldAt`, `loadShown` (ui model/views.ts); `readFar` (core data/far.ts), `rowTexts` (export.ts, for the calendar address); `parseAggregate(…, objects)` for charts; emails over two links.
- For the next step: `loadShown(source, model, def, docs, names) → {rows, titles}`; `joinFar` groups in the database; report group checks in spec views.ts.
- Run: `npx vitest run packages/ui/src/node/far.test.ts packages/spec/src/far.test.ts`
- Decision: D-286. Split: lists in groups and values over links on forms are 03c. Both acceptance apps pass `check` without the copies; the one booking form only lost two fields until 03c.
- Open: `FormEditor` is lazy now (studio 96.1 of 100 KB). An open list does not refresh when a record behind a link changes, as with link titles before. `docs/DECISIONS.md` is long past its 60 lines.

## Phase 29 — Values that stay right

| Step | Status | Commit |
| --- | --- | --- |
| [01a-rules-between-fields](../steps/faz-29/01a-rules-between-fields.md) | done | 6e787f1 |
| [01b-rules-in-the-studio](../steps/faz-29/01b-rules-in-the-studio.md) | done | bcb5b7e |
| [02-copies-that-follow](../steps/faz-29/02-copies-that-follow.md) | done | 1150e45 |
| [03a-values-over-links](../steps/faz-29/03a-values-over-links.md) | done | b5d483b |
| [03b-names-in-lists](../steps/faz-29/03b-names-in-lists.md) | done | f893501 |
| [03c-lists-in-groups](../steps/faz-29/03c-lists-in-groups.md) | done | c35b06a |
| [04-loose-ends](../steps/faz-29/04-loose-ends.md) | done | df4a971 |
| [05-phase-29-close](../steps/faz-29/05-phase-29-close.md) | done | e51a411 |

### faz-29/03c — done (c35b06a)

- What is there: list views take `group_by: status | session.course.name | -starts_at:month` (`listGroup` in spec views.ts, `parseGroupBy` in far.ts); headings with counts in table, phone cards and text form, `(continued)` over pages. A form's layout names fields over links: read-only (`farOfForm`, `loadFormFar`), new when another record is picked. The studio offers both.
- For the next step: `ListQuery.group {field, by?, desc?}`, API `_group=[-]field[:unit]`, page `groups: [{key, count, at, rows}]` (`groupedList` in core records.ts); `groupText`, `periodLabel` (now in ui model/format.ts); `ListDraft.flat` for lists without their groups.
- Run: `npx vitest run packages/ui/src/node/list-groups.test.ts`
- Decision: D-287. Ideas from PHPMaker stand in step 05 as candidates for the next phase.
- Open: a group reads and sorts all records under the filters (100 000: 0.25–0.4 s, plain list 0.02 s); a linked record the reader may not open heads its group with a short id; the start bundle is at 264.5 of 265 KB.

### faz-29/04 — done (df4a971)

- What is there: `emailChannel(words)` (core notify.ts) with `noticeWords(model)` (cli) from `sayNotice`; SD058 warns about a `naming` two records can share; `checkDir(dir, { file })` puts errors of other files in one line; `shareModules(modules, late)` loads `@specdesk/ui` only with component views; "My work", proposals and their texts load when opened.
- For the next step: the start is at 259.3 of 265 KB; big parts still in it are `form.tsx` with comments, assignments and the table editor. A value only component views need goes into index.ts without weight for others.
- Run: `npx vitest run packages/cli/src/notice-words.test.ts packages/cli/src/mcp-write.test.ts`
- Decision: D-288. The plan of phase 30, "Living dashboards", stands in step 05.
- The keyboard walk: the phone field failed twice before 154f053 (faz-28/05) and in no nightly since; three runs here passed.
- Open: titles written in the spec or a hook have one language in emails and in the bell.

### faz-29/05 — done (e51a411)

- What is there: `tooFar`/`FAR_LINKS` (spec far.ts) for every path a request names; `refuseRules` (core rollups.ts) asks `checks` after a recount or a follow; `erasedHere` and the lock on the far end (copies.ts); `follow(…, erased)` hands its records to erase.ts for history and emails; `data` takes titles for ids.
- For the next step: the start is at 259.3 of 265 KB; packages by size: `node scripts/bundle-size.mjs`. `src/data/copies.test.ts` runs on PostgreSQL in the nightly.
- Run: `npx vitest run packages/core/src/data/{checks,copies,rollups}.test.ts`
- Decision: D-289, D-290 (phase 30, steps in docs/steps/faz-30).
- Open: a follow over far more than 10,000 copies is not measured; a print title does not fill `{field}`; `data` cannot delete.
