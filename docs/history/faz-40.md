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
