# Phase 40 / 02a — Worked out unless typed

**Goal:** a value the app works out, that a person may change, is one field.

**Why:** "the last day is worked out, but the office may promise another" took a second field and `coalesce` in the acceptance run.

**Tasks**

- `default` takes an expression (`default: "= lent_on + tool_days"`) on the fields of the record: worked out when the record is saved
  and the field is empty, shown in the form before that, as a computed field is.
- What happens when the source changes later: a typed value stays, a worked-out one follows until the record is saved by hand with
  another. Decide whether the record remembers which it is, and write the decision down (D-382: it does not, the value tells).
- Studio, `check` (cycles, types), import (an empty cell is worked out), docs.

**Done when:** a loan gets its day by itself, keeps the one that was typed, and the form says which it is.

**Out of scope:** rows of tables (02b); defaults from other records by a filter; hooks that suggest.
