# Phase 22 / 03a — The app of an unsaved spec

**Goal:** The server runs the app a builder is editing, before it is saved.

**Tasks**

- `POST /_studio/sandbox` (file, edits, role) starts the unsaved spec's app on an in-memory database with sample records; spec errors come back as check lines.
- `/_studio/sandbox/<id>/…` is its REST API: reads only, as the role asked for, for the studio role alone.
- A change of a view or page keeps the records; old and idle apps give their memory back.
- Refused writes and unknown ids have codes of their own.

**Done when:** a test reads a record with an unsaved field through the API, every write is refused, and no file or real record changes.

**Out of scope:** drawing it (03b).
