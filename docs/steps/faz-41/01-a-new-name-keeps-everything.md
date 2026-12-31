# Phase 41 / 01 — A new name keeps everything

**Goal:** `renamed_from` loses nothing but the old name.

**Why:** the acceptance run of phase 40 renamed `hall` to `venue`: the records came along, their history did not. Migrations do not touch
`sd_core`, where some twenty tables name the object of a record (history, comments, files, assignments, approvals, settings of emails and
keeping times, public forms, feeds), and a renamed field drops out of the history as well.

**Tasks**

- List every table and setting that holds the name of an object, field, option or step; a test fails for a new one that nobody placed.
- A renamed object: its rows follow in the transaction of the migration. The history is chained (D-035, D-325): `rewriteAudit`, or names
  from before kept beside it and looked up; decide by what `db verify` can still prove.
- A renamed field: the history shows its former changes under the new label, with the read rules of the field of today.
- Databases renamed by an earlier version: say what stands under names nobody has, and a way to give it back.
- Addresses with the old name (links in emails sent, saved views) lead to the new one, or say so.

**Done when:** an app with one of each is renamed, object and field, and every screen of the record is as before; `db verify` fits.

**Out of scope:** renaming roles and apps.
