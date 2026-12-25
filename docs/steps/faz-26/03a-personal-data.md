# Phase 26 / 03a — Personal data: find and take out

**Goal:** An organisation can answer a person who asks what is stored about them.

**Tasks**

- The spec marks fields that hold personal data (`personal: true`); the reference, the studio and `check` know it.
- An admin finds everything about somebody by name or email address across objects, comments and sent messages, and takes it out as one file.
- Agents can neither read out nor erase in bulk (D-176).

**Done when:** a search finds somebody in a record, a deleted one, an old value and a comment, and the file holds the picked records only.

**Out of scope:** erasing (03b); files of the records.
