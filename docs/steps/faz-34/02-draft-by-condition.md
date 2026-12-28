# Phase 34 / 02 — A draft by a condition

**Goal:** A print says DRAFT for a reason of the app, not only by its state.

**Tasks**

- `draft` of a print also takes a condition in the query language (`draft: { where: 'status=approved&total[gt]=300&checked=false' }`), beside the list of states.
- `check` reads it like every other condition; text form, PDF and labels follow it; the studio edits it with its condition editor.

**Done when:** the repair shop of the acceptance run in phase 32 can print its big jobs as drafts.

**Out of scope:** other stamps than DRAFT.
