# Phase 29 / 01 — Rules between fields

**Goal:** "A session cannot end before it starts" is a line in the spec, not a hook.

**Tasks**

- `checks` on an object: a formula that must be true (`ends_at >= starts_at`), a message in both languages, the field it stands at; dates and times compare in formulas.
- The same rule in the form while typing, in the API, imports and actions on many records; an empty value breaks no rule.
- `db plan` tells how many records break a new rule, as it does for `min`.
- The studio adds and changes one; `check` finds a rule that can never be true or names a hidden field.

**Done when:** the training app of faz-28/05 needs no hook for its times, and the refusal says what the app wrote.

**Out of scope:** rules over linked or many records.
