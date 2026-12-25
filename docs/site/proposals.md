# Agent proposals

Agents read real data but never change it by themselves. A change an agent wants (a new
record, new field values, a transition or a comment) is stored as a **proposal**. A person
who may make that change approves it, and only then is it applied, or rejects it with a note.
Nothing is needed in the spec.

## Agent keys

An API key can be an agent key:

```bash
specdesk admin create-key <tenant-id> <email> --roles buyer --agent
```

or `POST /api/v1/_auth/keys` with `{"agent": true}`. An agent key reads what its roles may
read. Every other request except `POST /api/v1/_proposals` (and `POST /api/v1/_live/ticket`) is refused with `AU012`.

MCP `data` on a real database (`DATABASE_URL`) acts as an agent too: `insert`, `update`,
`transition` and `comment` need a `reason` and become proposals; `import` is off. On the
agent's own PGlite database (`--pglite`) they write as before, so apps can be built and tested.
`specdesk mcp <dir> --pglite <path> --agent` treats a PGlite database as real data, to try
the proposal flow (the eval `triage-proposals` runs this way).

## Proposing

```http
POST /api/v1/_proposals
{"object": "supplier", "operation": "update", "id": "0193…", "version": 3,
 "values": {"tax_id": "TX-9"}, "reason": "Tax id on the last three invoices"}
```

| operation    | needs                                        |
| ------------ | -------------------------------------------- |
| `insert`     | `values`                                     |
| `update`     | `id`, `version` (as read), `values`          |
| `transition` | `id`, `transition`; `version` is optional    |
| `comment`    | `id`, `values: {"body": "…"}`                |
| `amend` | `id`; `values` are optional |
| `send` | `id`, `values: {"to": ["…"], "subject": "…", "text": "…"}`; needs a print view with [`send`](email.md#sending-a-record-to-somebody-outside) |

An email is decided by itself, never together with other proposals, because somebody outside reads
it: the page shows the addresses, the text and the PDF.

The proposer must be able to read the object and the record. The reason (up to 1000
characters) is required. `insert` and `update` values are checked against the spec at once: an
unknown field, a wrong type or a missing required field is refused, and the answer names the
fields. What depends on data is checked when the change is applied: permissions, links, unique
values, hooks and the version. A link may be written as a key (a name or unique value).

## In the app

- **Agent proposals** in the sidebar (with the number of open ones) lists open proposals
  newest first: the record, who proposed what, the proposed values and the reason. Approve
  or Reject on each card; with the keyboard, J / K move, A approves, R rejects (a note is
  optional). The Decided tab shows who approved or rejected each one.
- Select several open proposals (the box on each card, or X on the focused one) and
  Approve or Reject them together: each is sent and checked on its own, and the page lists
  the ones that failed with their message.
- When a proposal arrives, everyone who may decide it (who could make the change) gets a
  notification, and an email when the email outbox is on; one per proposal. A person is
  not told about their own proposal; the owner of an agent key is.
- A record's **Activity** shows "proposed …", "approved a proposal" and "rejected a proposal"
  events; an open one has Approve and Reject buttons right there.
- A stale proposal shows the `PL026` message and its hint. Live updates refresh the list.
- `specdesk render --text <dir> /_proposals` (and `/_proposals?decided`) prints the screen.

## Deciding

- `GET /api/v1/_proposals` lists open proposals you may read (`?object=`, `?id=`,
  `?status=open|approved|rejected|all`).
- `POST /api/v1/_proposals/<id>/approve` applies the change **as you**: your permissions,
  the object's hooks and validation, and the version check. If the record changed after the
  proposal, it is refused with `PL026`; reject it and let the agent propose again.
- `POST /api/v1/_proposals/<id>/reject` with an optional `{"note": "…"}` keeps the proposal
  as rejected. Only someone who may make the change rejects it.

A decided proposal stays as it is (`PL025`). The audit entry of an approved change names the
approver as the user and the proposal (`proposal_id`), and the proposal names the agent, so
both are on record.
