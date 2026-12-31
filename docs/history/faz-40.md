# faz-40: handoff notes

### faz-40/01a — done (02f57d8)

- What there is: `weekday(d)` (1 Monday to 7 Sunday), `month(d)`, `year(d)` in spec/src/expr.ts (`DAY_PARTS`), of a day or of a time on the clock of the app.
- For the next step: a set of a transition reads them (`packages/core/src/data/week.test.ts`).
- Run: `npx vitest run packages/spec/src/expr.test.ts packages/core/src/data/week.test.ts`
- Decision: D-380.
- Open: step 01 was split, 01b has the rule about other records.

### faz-40/01b — done (a77a072)

- What there is: `checks.<name>: { none, where, on?, message, field? }`, in the model `ObjectDef.guards` (`canonicalGuards` in spec/src/checks.ts, `checkFilled` in load.ts, SD056); `askOthers` in core/src/data/records.ts asks it after the write, behind a lock on the values named with `=`; refused with DV029.
- The studio shows such a rule and keeps it, also when a field is renamed (`others` of `RuleRow`, `ruleAsks`); it is written in the file.
- Run: `npx vitest run packages/core/src/data/others.test.ts packages/ui/src/app/checks-editor.test.tsx`
- Decision: D-381.
- Open: a record that begins to meet the filter by a change of its own is not looked for; `tool-loans` keeps its hook, as its brief wants an error code of its own.

### faz-40/02a — done (7e52af4, cf433a1)

- What there is: `default: "= lent_on + 14"` → `Field.worked` (`workedText` in spec/src/expr.ts, `computeTop(def, doc, now, earlier)` and `workedOut` in spec/src/compute.ts, SD062); `withComputed` in core/src/data/records.ts keeps what was typed over hooks and checks what was worked out; `FormField.worked` and its line under the input in form.tsx; `valid_until` of the quotes example.
- For the next step: `Step.open` in `computePlan`; `computeRows` has no rows from before yet; the start package has 0.9 KB left.
- Run: `npx vitest run packages/core/src/data/worked.test.ts packages/ui/src/app/form-worked.test.tsx`
- Decision: D-382.
- Open: rows of tables are refused (02b); a renamed field in a formula is told by `check`, not rewritten, as for `computed`.
