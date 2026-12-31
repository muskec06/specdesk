# Phase 41 / 02 — Said while changing

**Goal:** `db plan` says everything a change will do to an app in use, in words that lead on.

**Why:** the acceptance run of phase 40 found the raw words of the database, and one thing that happened without a word.

**Tasks**

- A new `min`, `max`, `pattern` or `required_if` that records break: their number, object and field, and the way out (now MG010 with
  the name of a constraint); no records of other organisations are told of.
- An email or keeping time that a change turns off (its text changed) is told by `db plan` and `db apply`.
- `--move dish.allergens:nuts=peanut,milk=dairy`: the hint names the second `--move`; two moves of one field are one line of history.
- `--dry-run` and the history say what changed in the lines of a table, not `2 -> 2`.
- `data export` of an object with a table can bring its lines.

**Done when:** the change of the acceptance run (rename, split option, a new `min` that one record breaks) takes no look into the
database.

**Out of scope:** undoing a migration.
