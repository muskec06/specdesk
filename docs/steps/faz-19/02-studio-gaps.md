# Phase 19 / 02 — What the studio cannot do

**Goal:** A list, kept by a test, of the spec keys the studio has no field for.

**Tasks**
- A test walks the spec schemas and the studio's editors: a key without a field must be on an
  allow-list with a reason (YAML only). New keys then cannot be forgotten.
- Go through the studio by hand on a new app; note where a person who does not know YAML stops.
- Fix the plain ones: `icon`, `tone`, `sample`, `offline`, `languages`, `currency`, `company`.
- Split the rest into 03a/03b.

**Done when:** the test is in; the plain keys have fields with TR + EN texts; the list is written.

**Out of scope:** new spec features; editing hooks (they are code).
