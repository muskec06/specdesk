# Phase 47 / 02b — Lines in one go

**Goal:** the lines of a request are typed on the page of the request, also when they are records of their own.

**Tasks**

- Related records that belong to their record (`belongs: true`) can be typed in rows under it: a new row with Tab or Enter, pasted from a sheet, on a phone one under the other.
- Saved together with the record or not at all, with the message at the row. Rights, hooks and checks run as for each record by itself.
- With a new record too: its lines before the first save.
- Text render and a browser check; measured against the form of step 01b: five lines in one save.

**Done when:** a request with five lines takes one save, and a wrong line says where.

**Out of scope:** rows of records that do not belong to the one they are under.
