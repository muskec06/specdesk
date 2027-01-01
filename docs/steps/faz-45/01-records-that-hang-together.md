# Phase 45 / 01 — Records that hang together

**Goal:** a record and the ones that belong to it are closed and removed as one thing.

**Tasks**

- A link may say that its record belongs to the other one: then a state that locks the other locks it too, and the message names that record and its state.
- Deleting a record others need (a required link, or one that belongs) is refused with how many and which; those that belong may go along when the spec says so. Taking an import back asks the same.
- A record that cannot be found because a row rule excludes it from a write, though the person reads it, says which rule holds and not that it is not there.

**Done when:** the lines of a paid job cannot be changed, and a job with lines cannot be deleted, without a role or a hook made for it.

**Out of scope:** chains of more than one step.
