# Activity timeline

Every record has one timeline: what changed and who changed it, workflow transitions,
comments and assignments, newest first. Nothing is needed in the spec.

## In the app

A saved record's form shows **Activity** under the comments, in place of the older History
panel: who did what and when, field changes as `Label: old → new` with formatted values and
link titles, transitions by their labels, comment text and assignment events. It shows the
latest 10 events; **Show older** loads more. `specdesk render --text` prints the same lines
after the form (`activity (N, older: yes):`). A page shows the recent activity of an object
with the `activity` block (see [Pages](pages.md)).

## What it holds

| Kind | From | Carries |
| --- | --- | --- |
| `create`, `update`, `delete`, `restore` | the audit log | `changes`: field → `[old, new]` |
| `transition` | the audit log | `transition` (name) and `changes` |
| `comment` | comments (not deleted) | `body` as it reads now |
| `assigned`, `assignment_done`, `unassigned` | assignments | `assignee`, `due_date` |

`user` is who did it (`id`, `email`, `name`), or null for the system, a removed user, or an
unassignment. Of a table each row says what changed in it, as in the history: `Lines, row 2: Quantity 1 → 3`. Fields marked `hidden` in the
spec are left out of `changes`, and an update that touched only hidden fields is left out. So are fields the reader's roles may not read (`read`), and
proposals that would change them.
Fields no longer in the spec are left out too. Comments are left out for objects with
`comments: false`.

## Who sees it

Whoever may read the record reads its timeline. The object timeline lists recent activity of
the live records the caller may read (only their own with `own` read access, only matching ones with a `where` rule), e.g. for a
dashboard.

## When somebody changes it in the database

The platform never changes what the history says, except when it takes personal data out. Whoever
may write to the database could. That shows: each entry has a hash over what it says and over the hash
of the entry before it, and the number of entries of each record is kept as well. A changed, removed,
added or exchanged entry does not fit any more.

- The record says so above its activity, and which entry is the first that does not fit.
- Every night the server looks at all of them. The admins get a notice when something new does not fit, once, and the
  organisation screen (`/admin/organisation`, `GET /api/v1/_admin/history`) says when it was looked at last and names the records.
- `specdesk db verify` reads the histories of the whole database, those of people and settings too, names
  the first entry of each that does not fit, and ends with exit code 1. Half a million entries take about
  5 seconds.
- Erasing, keeping times and emptying the trash take values out of the history as before. The hashes of
  that record are then made anew, so that nothing of the values stays, not even in a hash. A history
  that did not fit before is still reported afterwards.
- A database from before 0.3.0 gets its hashes once, with the upgrade: what was changed before that cannot
  be seen.

What it does not do: how the hashes are made is no secret, and there is nothing outside the database to
compare with. Somebody who may write to every table and takes the trouble can make the hashes anew, add an
entry with the function the platform itself uses, cut the newest entries off and correct the number, or
remove all entries of a record together with their number. Against that helps a backup that this person cannot reach, and
giving nobody but the server the password of the database.

## API

```http
GET /api/v1/<object>/<id>/_timeline?limit=50          one record
GET /api/v1/<object>/_timeline?limit=50               the object's records
GET /api/v1/<object>/_timeline?before=<next>          older events
```

The answer is `{"data": [...], "next": "<cursor>" | null}`; pass `next` as `before` for the
next page. `limit` is 1–200 (default 50). A cursor that was not returned by the API is refused
(`PL023`); a record the caller may not read is `DA003`.
