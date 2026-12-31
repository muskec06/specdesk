# Phase 42: handoff notes

### 01-times-and-days-in-rules — done (66596f3)
- What exists: `ceil`, `floor`, `add_minutes`, `add_months` in spec/src/expr.ts (`checkCall`, `call`), `shiftMonths` and `daysBetween` in zone.ts; `DayTools` (core/src/hooks/days.ts) in `HookContext` and `JobContext`.
- For the next step: a new function goes into `FUNCTIONS`, `checkCall`, `call`, the schema text (summary.ts, its budget is in cli/src/index.test.ts) and the hint of EX006.
- Run: `npx vitest run --project node packages/core/src/data/times-in-rules.test.ts`
- Decision: D-393. Tried: `tool-loans` with Haiku, 17/17 checks (13/17 before).
