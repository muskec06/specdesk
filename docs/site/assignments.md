# Assignments

An assignment asks a member to act on a record, optionally by a due date. Every object has
them; nothing is needed in the spec.

## Who may do what

| Action | Who |
| --- | --- |
| See a record's assignments | anyone who may read the record |
| Assign, change the due date, remove | a role that may update the record |
| Mark done | the assignee, or a role that may update the record |

The assignee must be a member who may read the record (`PL019`), and a person has at most one
open assignment per record (`PL021`). A done or removed assignment does not block a new one.
Removing hides an assignment; the database keeps it.

## Notifications and reminders

The assignee gets a notification (and an email when the outbox sends email):
`Bob assigned PO-0042 to you (due 2027-01-04)`. Every day at 06:00 UTC the system job
`sd:assignment-reminders` notifies each assignee whose open assignment is past its due date,
once: `Overdue: PO-0042 (due 2027-01-04)`. Changing the due date allows one more reminder.
`specdesk serve` always runs this job.

## My assignments

Any list takes `_assigned=me`: only the records with an open assignment for the caller, e.g.
`GET /api/v1/purchase_order?_assigned=me&sort=-created_at`. Other values are refused
(`QL004`).

## API

```http
GET    /api/v1/<object>/<id>/_assignments                open first, by due date
POST   /api/v1/<object>/<id>/_assignments                {"user": "ada@example.com", "due_date": "2027-01-04"} → 201
PATCH  /api/v1/<object>/<id>/_assignments/<assignment>   {"due_date": null} or {"done": true}
DELETE /api/v1/<object>/<id>/_assignments/<assignment>   → 204
```

`user` is an email or a user id. An assignment has `id`, `user` and `assigned_by` (`id`,
`email`, `name`), `due_date`, `created_at`, `done_at` and `mine` (assigned to the
caller). Errors: `PL008` (bad date, or `done` other than true), `PL019` (assignee cannot read the record), `PL020` (no such
assignment), `PL021` (already assigned), `PL022` (not allowed). Agents do not assign on a real
database (D-176).
