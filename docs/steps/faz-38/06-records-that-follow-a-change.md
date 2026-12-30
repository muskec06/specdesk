# Phase 38 / 06 — Records that follow a change

**Goal:** What a changed spec asks of the records that are there is done by the tool, not by a workaround.

**Known before** (acceptance run of phase 37): `db plan` says that three records are in a state that goes (MG014), but only a step leads out
of a state, so a step had to be added, applied, run and removed again. A new `default` leaves records from before it empty, and
`filter: done=false` does not count them. `data update` with the values that are there makes a version; an import does not (D-361).

**Tasks**

- `specdesk db move <dir> <object>.<field> <old>=<new> [...]`: records with an option that goes get another one, in one transaction with
  an entry in the history that says so; `--dry-run` counts. Refused for an option that stays or a target that is none. MG014 names it.
- `db plan` tells how many records are empty in a field that got a `default`, and `db move <object>.<field> =<value>` fills them. The same
  hint where a yes/no field without `default` is filtered by `=false`.
- `data update` that changes nothing says so and makes no version.
- `render --text` finds a record as `data` does: by a unique text or its title.
- A block of live values without a record says that the filters of the page do not reach it, as other blocks do.

**Done when:** the change of the greenhouse workflow (sown, growing, ready, sold → sown, checking, ready, sold) goes through with `db move`
and `db apply` alone, in a test; the history of the moved records says who moved them.

**Out of scope:** moving by a condition or an expression (that is a job or an import); undoing a move.
