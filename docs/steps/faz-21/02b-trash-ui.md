# Phase 21 / 02b — Bring back what was deleted: screens

**Goal:** A person takes back a delete without knowing the API.

**Tasks**

- `deleted` and `restore` in the UI's source (HTTP, `node/record-source.ts`, fake source).
- "Undo" in the notice after deleting one record or a selection.
- A "Deleted" list per object for roles that may delete: who, when, Restore; a clash shown in words.
- `keep_deleted` in the studio's app settings; the delete question says how long a record can come back.
- The UI code budget: 334 of 340 KB were used before this step; trim first.

**Done when:** a UI test for Undo and one for the list, text render of the list, phone and accessibility checks.

**Out of scope:** undo for edits; removing single records for good by hand.
