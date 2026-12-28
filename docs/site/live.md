# Live updates

When someone saves a record, comments or changes an assignment, every signed-in user who may
read that record hears about it at once. Nothing is needed in the spec.

## How it works

1. The write announces itself in its own transaction with PostgreSQL `NOTIFY` on the channel
   `specdesk_live`. PostgreSQL sends it only on commit, so a rolled back write announces
   nothing. PGlite does the same inside its process.
2. Each server process holds one `LISTEN` connection and fans the announcements out to its
   open event streams. With several replicas on one database, a write on one replica reaches
   the users connected to the others.
3. A stream only carries changes its user may read: same tenant and app, read permission on
   the object, and for roles that read only their own rows, only those rows (with a `where` rule: rows that met it before or after the change). API keys limited
   to some objects hear only about those.

An announcement holds ids only. The client fetches what it shows again, through the normal
permission checks.

## In the app

The web app keeps one stream open per signed-in browser tab.

- Lists, boards, calendars, reports, the activity timeline, comments, assignments and My work refresh
  by themselves. Changes that arrive close together are applied together.
- An open form that someone else saved reloads itself and says who updated it. If you have
  unsaved edits, it keeps them and shows a notice instead: reload to see the other change
  (your edits are dropped), or save and get the usual conflict message. A deleted record
  shows a notice too. Your own changes are not announced back to you.
- After a dropped connection the app reconnects (1 s, doubling up to 30 s) and refreshes
  everything on screen, since changes made in the gap are not replayed.
- With the session cookie the stream just opens. With a bearer token (API key or OIDC),
  which `EventSource` cannot send, the app first gets a ticket (below) and asks for a new
  one on every reconnect.

## API

```http
GET /api/v1/_live        Accept: text/event-stream
```

```text
retry: 3000
: connected

id: 1
event: change
data: {"object":"purchase_request","id":"0193…","kind":"record","action":"submit","by":"0192…"}
```

- `kind` is `record`, `comment` or `assignment`.
- `action` is `insert`, `update`, `delete` or `restore`, a transition name, or for comments and
  assignments `add`, `edit`, `done` or `remove`.
- `by` is the user who made the change. Lines starting with `:` are keep-alives, sent every
  25 seconds.
- With `?watch=` the stream also carries the values of [signals](signals.md#following-them).
- A client that does not read does not hold up the server: up to 500 changes wait for it, after
  that, or after about five minutes, its stream ends.
- A stream that drops should reconnect (browsers do it after `retry`) and fetch everything
  it shows, since changes made during the gap are not replayed.

### Tickets for bearer tokens

```http
POST /api/v1/_live/ticket      Authorization: Bearer sdk_…
→ {"data": {"ticket": "sdt_…", "expires_in": 60}}
GET /api/v1/_live?ticket=sdt_…
```

A ticket acts as the token it came from (same user, tenant, roles and key limits) for 60
seconds, on any server of the database, and only on `/_live`. Revoking the token ends its
tickets. An invalid or expired one is refused with `AU013`: get a new ticket for each
reconnect. Request logs leave the query string out, so tickets are not logged.

## Behind a proxy

Event streams are long-lived responses. The server sends `X-Accel-Buffering: no`, which
turns off response buffering in nginx. Proxies must not cut idle responses shorter than about
a minute; the keep-alives keep a quiet stream busy.
