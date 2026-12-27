# Phase 31 / 07a — A notice when a measure passes a limit

**Goal:** Nobody has to look at the page to know.

**Tasks**

- `watch` on a report measure with marks: when the tone changes for the worse, the named roles get a notice, by email too when mail is set up; once per change, not per run.
- `for` a time: only what has been over the limit that long opens a notice, so a short peak tells nobody.
- `back` a margin: it closes by itself once the value is clearly on the good side again, not when it moves around the limit.
- Checked by the job runner; `check` lets only roles be told that may read the whole report, so the number is the same for each reader.

**Done when:** a stock falling below its limit is told once, and again only after it had recovered.

**Out of scope:** the list of notices, silence and the studio (07b); tiles; texts or phone messages.
