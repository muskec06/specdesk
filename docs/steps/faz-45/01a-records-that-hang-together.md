# Phase 45 / 01a — Records that hang together

**Goal:** a record and the ones that belong to it are closed and removed as one thing.

**Tasks**

- A link may say that its record belongs to the other one (`belongs: true`): then a state that locks the other locks it too, and the message names
  that record and its state. It keeps its live copies meanwhile, and is deleted and restored with it.
- Deleting a record others need by a required link is refused with how many and which. Taking an import back asks the same.
- A record somebody reads and may not write says so, and not that it is not there.

**Done when:** the lines of a paid job cannot be changed, and a person with lines cannot be deleted, without a role or a hook made for it.

**Out of scope:** chains of more than one step; what the screens show before one tries (01b).
