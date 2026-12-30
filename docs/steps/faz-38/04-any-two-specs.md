# Phase 38 / 04 — Any two specs, one way between them

**Goal:** Schema diff and migration hold for specs nobody wrote by hand, and a failure comes back as the smallest spec pair that shows it.

**Tasks**

- `fast-check` as a dev dependency (MIT, as is `pure-rand`, the one it needs; a decision line, as D-007 asks).
- A generator of small valid specs: a few objects, fields of every stored type, links, required and unique fields, a workflow field; every
  generated spec passes `specdesk check`.
- Properties on PGlite: (1) the diff of a spec with itself is empty; (2) applying A and then the plan from A to B, with what destroys
  allowed, gives the same physical schema as applying B to an empty database, but for the order of columns; (3) a plan that was not
  allowed to destroy never drops a table or a column.
- A failure prints one line with the seed and path to run it again, and the shrunk pair as YAML; `pnpm test` runs a fixed seed with a
  small number of cases, the nightly run many cases with a new seed that it logs.

**Done when:** the three properties pass in `pnpm test` within a time stated in the handover note, a bug put into the diff on purpose is
found and shrunk in a test of the tests, and the nightly job runs the long form.

**Out of scope:** migration of data (`upgrade-data`); properties for permissions, queries and the UI; fixing more than the bugs these
three properties find.
