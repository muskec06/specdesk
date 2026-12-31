# Phase 42 / 01 — Times and days in rules

**Goal:** the end of a visit, a dose rounded up and a due day in a year are formulas; a hook never does the calendar itself.

**Why:** the acceptance run of phase 41 took a hook for `start + minutes`; an eval wrote a calendar in a hook and was wrong by 1,970 years.

**Tasks**

- Expressions: `ceil(x)`, `floor(x)`, `add_minutes(t, n)`, `add_months(d, n)` (the last day of a shorter month). The hint for an unknown function names all there are.
- Hooks: `ctx.addDays(day, n)`, `ctx.addMonths(day, n)`, `ctx.daysBetween(a, b)`; the reference shows one.
- The forms and the server work them out the same; `llms.txt`, concepts, schema text.

**Done when:** the clinic needs a hook only to finish a visit; `tool-loans` passes with Haiku.

**Out of scope:** working days, time zones of a record.
