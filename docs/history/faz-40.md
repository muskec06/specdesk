# faz-40: handoff notes

### faz-40/01a — done (02f57d8)

- What there is: `weekday(d)` (1 Monday to 7 Sunday), `month(d)`, `year(d)` in spec/src/expr.ts (`DAY_PARTS`), of a day or of a time on the clock of the app.
- For the next step: a set of a transition reads them (`packages/core/src/data/week.test.ts`).
- Run: `npx vitest run packages/spec/src/expr.test.ts packages/core/src/data/week.test.ts`
- Decision: D-380.
- Open: step 01 was split, 01b has the rule about other records.
