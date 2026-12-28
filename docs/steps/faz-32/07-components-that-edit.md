# Phase 32 / 07 — Components that edit

**Goal:** An app's own component can also edit a field.

**Tasks**

- `widget` components get `onChange`, `error` and `readonly`; the value goes the way of every other: rules, live checks, saving, drafts offline.
- Without the component's code the plain field stands there; keyboard and label rules in the docs; `scaffold component --edits`.

**Done when:** a component of an example (a colour or a place on a plan) edits a field on form and phone, and a broken one does not take the form down.

**Out of scope:** components in list cells.
