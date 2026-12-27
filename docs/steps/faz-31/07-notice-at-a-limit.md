# Phase 31 / 07 — A notice when a measure passes a limit

**Goal:** Nobody has to look at the page to know.

**Tasks**

- `watch` on a report measure or a tile with marks: when the tone changes for the worse, the named roles get a notice and, where wanted, an email; once per change, not per run.
- `for` a time: only what has been over the limit that long opens a notice, so a short peak tells nobody.
- `back` a margin: it closes by itself once the value is clearly on the good side again, not when it moves around the limit.
- Open and closed notices as a list with since when; one can be silenced for a time, which others see.
- Checked by the job runner, counted with the rights of each reader.

**Done when:** a stock falling below its limit is told once, and again only after it had recovered.

**Out of scope:** texts or phone messages.
