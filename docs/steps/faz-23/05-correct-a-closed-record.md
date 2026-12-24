# Phase 23 / 05 — Correct a closed record

**Goal:** A mistake in an approved record is corrected without losing what was approved.

**Tasks**

- Workflow: a final state may allow `amend` with roles. It makes a new record in the initial state that points to the old one; the old one is marked as replaced.
- Numbers show the order (PO-2027-00012-1). Reports and tiles leave out replaced records, unless the filter asks for them.
- Form with a link both ways, history, text form, API, tool for agents (as a proposal, D-176), studio field, docs, an example.

**Done when:** a browser test corrects an approved order; two people who amend at the same time get one new record.

**Out of scope:** undoing what hooks did outside the app.
