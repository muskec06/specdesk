# Phase 39 / 05 — Days that count

**Goal:** rules and titles say what people say: "at most 60 days ahead", "by {customer.name}".

**Tasks**

- Dates in expressions: `promised <= today() + 60`, `due - today()`, `lent_on + tool_days`; a whole number is days, a date minus a date is a
  whole number. Formulas, `checks`, `if` and `set` alike, in the browser too.
- `{customer.name}` in titles of notices, over one link as in emails, with the rights of who reads (D-370).
- `--values` takes the label of an option where it is the only one with that label.
- The hint of WF009 says that `{customer}` prints the title of the linked record.

**Done when:** the three rules of the eval `tool-loans` need one hook less, and the eval passes without `Date.parse`.

**Out of scope:** working days, months in expressions.
