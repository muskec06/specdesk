# Phase 32 / 04 — Two pairs of eyes

**Goal:** Whoever prepared a record does not approve it, and its print says that it is a draft.

**Tasks**

- `not_by: [created_by, <user field>, <transition>]` on a transition: these people may not run it, stand-ins of them neither; the screen says who can.
- `draft: [states]` on a print view: DRAFT / TASLAK across every page, on the print page and in the PDF, also in emails.

**Done when:** a test walks every way round it (stand-in, API, agent proposal, bulk action), and the PDF of a draft shows the word on every page.

**Out of scope:** digital signatures.
