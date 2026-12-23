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
unassignment. Table fields show row counts, as in the history. Fields marked `hidden` in the
spec are left out of `changes`, and an update that touched only hidden fields is left out. So are fields the reader's roles may not read (`read`), and
proposals that would change them.
Fields no longer in the spec are left out too. Comments are left out for objects with
`comments: false`.

## Who sees it

Whoever may read the record reads its timeline. The object timeline lists recent activity of
the live records the caller may read (only their own with `own` read access, only matching ones with a `where` rule), e.g. for a
dashboard.

## API

```http
GET /api/v1/<object>/<id>/_timeline?limit=50          one record
GET /api/v1/<object>/_timeline?limit=50               the object's records
GET /api/v1/<object>/_timeline?before=<next>          older events
```

The answer is `{"data": [...], "next": "<cursor>" | null}`; pass `next` as `before` for the
next page. `limit` is 1–200 (default 50). A cursor that was not returned by the API is refused
(`PL023`); a record the caller may not read is `DA003`.
