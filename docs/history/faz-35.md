# faz-35: handoff notes

### faz-35/01a — done (f8e356a)

- What: `>field` as a limit of alerts and of a signal block's marks: spec marks.ts (`limitField`, `limitOf`), core alerts.ts (`askLimits`, `judge`), records `numbers()`, ui signal-values.ts (marks of each key); `decimals` of a decimal signal; studio limit-value.tsx (`LimitValue`, `limitFields`)
- For the next step: a rule is judged in `judge()` / `bad()` of alerts.ts, the place for values of a choice; `opened`/`due` say what is told, the place for what is muted
- Run: `npx vitest run packages/core/src/live packages/cli/src/workshop.test.ts`
- Decision: 01 is split into 01a and 01b (alerts for choices and yes/no, muting); D-344
- Open: a changed limit counts within 30 s for alerts; SG007 (`back` looks like a value) does not look at limits from a field
