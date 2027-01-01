# Phase 45 — What belongs together (done)

| Step | Status | Commit |
| --- | --- | --- |
| [01a-records-that-hang-together](../steps/faz-45/01a-records-that-hang-together.md) | done | 285fa8e |
| [01b-seen-as-one](../steps/faz-45/01b-seen-as-one.md) | done | aa53a3e |
| [01c-corrected-with-its-parts](../steps/faz-45/01c-corrected-with-its-parts.md) | done | 09e4058 |
| [02-copies-that-know-their-link](../steps/faz-45/02-copies-that-know-their-link.md) | done | 5a94c49 |
| [03-whose-rows](../steps/faz-45/03-whose-rows.md) | done | b571606 |
| [04-in-their-language](../steps/faz-45/04-in-their-language.md) | done | 02bdd4d |
| [05-moved-in-by-command](../steps/faz-45/05-moved-in-by-command.md) | done | 6e598da |
| 06-release-0-3, moved to [46/05](../steps/faz-46/05-release-0-3.md) | waits for the user | |
| [07-phase-45-close](../steps/faz-45/07-phase-45-close.md) | done | 7fcf6a1 |

### 01a-records-that-hang-together — done (285fa8e)
- What exists: `belongs: true` (spec, SD063), `askOwner`, `refuseNeeded`, `partsOf` (core/src/data/record-save.ts), `reopened` (copies.ts), DA025, PE004 for a record one reads and may not write.
- For the next step: `amendValues` (spec/src/copy.ts) says what a corrected record takes over; parts are not among it yet (01c).
- Run: `npx vitest run --project node packages/core/src/data/belongs.test.ts`
- Decision: D-403.

### 01b-seen-as-one — done (aa53a3e)
- What exists: `closedBy` of a form (ui/src/model/form-view.ts), `partsOf` there for the question before a delete, `belongs` in the studio's settings of a link, `closed with …` in `render --text`.
- For the next step: a form of a part loads its record (`FormData.owner`).
- Run: `npx vitest run --project ui packages/ui/src/app/belongs.test.tsx`

### 02-copies-that-know-their-link — done (5a94c49)
- What exists: `refetch: true` beside `fetch` (`fillFetched` in core/src/data/record-links.ts; the form does the same before the save), EX002 of `default: "= link.field"` says what to write, DV028 at the field that was changed (`recount` in rollups.ts).
- For the next step: a typed value stays only when it came with the link.
- Run: `npx vitest run --project node packages/core/src/data/refetch.test.ts`
- Also: the review of 01 found eight faults (one: a record with limited totals could not be deleted); all are mended in 5c9a673.

### 01c-corrected-with-its-parts — done (09e4058)
- What exists: `copyParts` (core/src/data/record-save.ts), `partValues` (spec/src/copy.ts), `partOfCurrent` (record-base.ts) for reports, `_current=true` for lists, which `currentOnly` adds for parts (`revisable`, set by the loader).
- For the next step: whoever asks for what counts goes through `currentOnly`.
- Run: `npx vitest run --project node packages/core/src/data/belongs.test.ts`

### 03-whose-rows — done (b571606)
- What exists: `LinkedField.rows` (spec/src/linked.ts): a rule may start in a table (`lines.translator.user=$user`) or in an object that belongs to this one (`line.translator.user=$user`); `linkedCondition` and `withLinked` (core/src/data/linked.ts) ask the rows.
- For the next step: nothing.
- Run: `npx vitest run --project node packages/core/src/data/whose-rows.test.ts`
- Decision: D-404: own rows only = parts with a rule of their own, no masking of table rows.
- Open: a report grouped by links one may not read has several groups named `—`.

### 04-in-their-language — done (02bdd4d)
- What exists: `writesIn` (cli/src/emails.ts), `FormatOptions.locale` (ui/src/model/format.ts), `emailLanguages` and `screenLanguages` (spec/src/email-check.ts, IN003).
- For the next step: nothing.
- Run: `npx vitest run --project node packages/cli/src/emails.test.ts`
- Decision: D-405: the words of the platform and the PDF are in English for a language no screen is in.

### 05-moved-in-by-command — done (6e598da)
- What exists: `data imports|undo` (cli/src/data-imports.ts), `data remove` (data-record.ts), `sameWord` and whole numbers in groups (core/src/data/import.ts), `ID_COLUMN` (export.ts), `passedToday` (ui/src/app/report-mail.tsx).
- For the next step: nothing.
- Run: `npx vitest run --project node packages/cli/src/data-record.test.ts`
- Open: a CSV amount like `1.250` stays a question, as it may be 1.25; only whole numbers are taken with groups.

### 07-phase-45-close — done (7fcf6a1)
- What exists: `copyParts` copies rows as they stand (core/src/data/record-save.ts), `COPY_OF` (audit.ts), `checkCopies` (spec/src/load-fields.ts, SD063), `data restore` (cli/src/data-record.ts); evals and the acceptance run in packages/evals/results/README.md.
- For the next step: `partOfCurrent` (record-base.ts) is where a part of a replaced record is left out (`_current`).
- Run: `npx vitest run --project node packages/core/src/data/corrected-parts.test.ts`
- Decision: D-406.
- Open: a correction is made at today's prices when its price is `live`; nobody asked for another way yet.
