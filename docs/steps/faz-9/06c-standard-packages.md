# Phase 9 / 06c — Standard packages

**Goal:** specdesk ships reusable packages in `packages-apps/`, and the example uses one.

**Tasks**
- Package lookup also searches `SPECDESK_PACKAGES` (path list) and the bundled `packages-apps/`
  folder; the Docker image ships it and sets the variable.
- Move a domain-neutral part of the purchasing example (e.g. the item catalog) into
  `packages-apps/<name>` as the first package; purchasing uses and extends it.
- Goldens (render, reference, db, evals) updated; docker and demo checks still pass.

**Done when:** example checks with the package, all tests and the container checks green; push.

**Out of scope:** A registry or marketplace; publishing to npm (asked in 09).
