# Assignments

An assignment asks a member to act on a record, optionally by a due date. Every object has
them; nothing is needed in the spec.

## In the app

A saved record's form shows **Assigned to** under its title: each assignee with the due date,
`overdue` once an open assignment is past due and `done` when finished. A role that may update
the record assigns (a member and an optional due date), changes due dates and removes; the
assignee may mark their own assignment done from the menu next to their name. Every list has an
**Assigned to me** button (`_assigned=me`), and the command palette (Ctrl+K) offers
"<object> assigned to me" for each object. `specdesk render --text` prints
`assigned: Ada (due Jan 4, 2027, overdue)` after the form title and `filter _assigned=me` on
filtered lists.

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
`Bob assigned PO-0042 to you (due 2027-01-04)`. Every day at 06:00 (the app's time zone) the system job
`sd:assignment-reminders` notifies each assignee whose open assignment is past its due date,
once: `Overdue: PO-0042 (due 2027-01-04)`. Changing the due date allows one more reminder.
`specdesk serve` always runs this job.

## My work

**My work** in the menu shows what waits for you across objects: records whose
[approval](concepts.md#approval-by-several-people) is yours to give, your open assignments by due
date (overdue ones first, each with **Mark done**) and the agent [proposals](proposals.md) you may
decide. The menu counts them, live. Records you cannot read, or no longer can, are left out.

A record that waits for approval says the first columns of its object's list and its amount, and has a button for
the approval and for each other step you may run from there, like **Send back**. One that leads to an end, like a
refusal, is asked before it runs. A step that opens an email afterwards is run on the record. If the record changed
since the list was read, nothing runs and the list shows it anew.

`GET /api/v1/_work` returns `approvals` (`transition`, the record's `version`, `others` and `for`, the people you may
approve for), `assignments` (as below, plus `object`, `record_id` and the record's
`title`), `proposals` and `more`, true when one of them has more than the 200 sent.
`specdesk render --text <dir> /_work` prints the screen.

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
