# Phase 31 / 02 — The rows of that database

**Goal:** What the old tables hold is in the new app, with its links.

**Tasks**

- `specdesk data import --from-db <url>`: tables in the order of their links, old keys turned into new ids, the same rules as an import (all or nothing for each object, problems by table, row and column).
- A dry run with counts first; running it again changes nothing twice.

**Done when:** the sample database of 01 moves over with the same counts and sums, 100,000 rows in a measured time.

**Out of scope:** files kept in the old database; running both side by side.
