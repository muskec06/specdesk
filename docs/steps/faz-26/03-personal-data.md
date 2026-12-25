# Phase 26 / 03 — Personal data

**Goal:** An organisation can answer a person who asks for their data or for its removal.

**Tasks**

- The spec marks fields that hold personal data (`personal: true`); the reference, the studio and `check` know it.
- An admin finds everything about somebody by name or email address across objects, comments and sent messages, and takes it out as one file.
- Erasing overwrites the marked fields in the record, its history, the trash and its attachments, keeps the record and its amounts, and says what was erased by whom, not the values.
- Agents can neither read out nor erase in bulk (D-176).

**Done when:** after erasing somebody, a search of the database finds the name nowhere the spec marked.

**Out of scope:** legal advice; which fields are personal is the builder's decision.
