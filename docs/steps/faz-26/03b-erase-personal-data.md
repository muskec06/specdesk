# Phase 26 / 03b — Personal data: erase

**Goal:** An organisation can remove a person who asks for it.

**Tasks**

- Erasing overwrites the marked fields in the picked records, their history, the trash, proposals and attachments, and the comments and sent messages that name the person; it keeps the records and their amounts.
- It says before what will go and what stays, asks for the words again and cannot be undone; the audit log says what was erased by whom, not the values.
- Required and unique fields get a value that fits; `check` warns about a computed or fetched copy of a marked field that is not marked.
- Backups still hold the values: the docs say so.

**Done when:** after erasing somebody, a search of the database finds the name nowhere the spec marked.

**Out of scope:** legal advice; which fields are personal is the builder's decision.
