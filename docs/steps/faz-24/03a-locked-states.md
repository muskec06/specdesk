# Phase 24 / 03a — Locked states

**Goal:** An approved order stays as it was approved, without a hook.

**Tasks**

- Spec: `workflow.locked` names the states whose records nobody changes or deletes: most agent runs of `correct-invoice` wrote a hook for that (23/06). Transitions, corrections and comments still work; code of the app still writes.
- `check`, error code, form, text form, studio, docs, an example.

**Done when:** tests cover a change, a deletion, a transition with the value it needs, a correction and a hook.

**Out of scope:** locking single fields by state.
