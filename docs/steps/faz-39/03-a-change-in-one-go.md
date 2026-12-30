# Phase 39 / 03 — A change of an app in use in one go

**Goal:** a state that becomes a tick, and a new required field, take one plan and one apply.

**Tasks**

- `db plan` tells of a new required field without a value for the records there (today `db apply` stops with MG010), and names the way.
- `db apply --fill <object>.<field>=<value>` fills it in the same transaction; `db move` takes a second field:
  `repair.status waiting=in_work --set waiting_for_parts=true`.
- `db move` works before the first apply of the changed spec, or `db apply` takes the moves with it: `--move`.
- The last label of a step or option (D-371) is not replaced by one the platform made of its name.

**Done when:** the change of the bicycle shop (three repairs in a state that becomes a tick, a required shop for all) is one plan and one
apply in a test, and the history says both in two languages.

**Out of scope:** moves by a condition or an expression.
