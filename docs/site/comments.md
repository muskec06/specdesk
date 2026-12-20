# Comments

People discuss a record on the record itself. Everyone who may read a record reads its
comments and may add one; nothing else is needed in the spec. An object turns them off with
`comments: false`:

```yaml
object: item
comments: false
```

## In the app

Every saved record's form has a Comments panel under the form: the comments oldest first, a
box to write one (Ctrl+Enter sends) and, on your own comments, Edit and Delete. Typing `@`
suggests members by name or email (arrow keys, Enter or Tab to pick, Escape to close);
mentions show as the person's name. `specdesk render --text` prints the comments of a
record after the form (`comments: none` when there are none).

## Mentions

`@<email>` in a comment mentions a member of the same tenant, e.g.
`Can you check the prices, @ada@example.com?`. The mentioned person gets a notification
(and an email when the outbox sends email) with a link to the record. A mention of someone
who may not read the record, or who is not a member, is refused (`PL017`), so a comment never
points a person at a record they cannot open. Editing a comment notifies only the people it
newly mentions.

## Who may change a comment

| Action | Who |
| --- | --- |
| Read, add | anyone who may read the record |
| Edit | the author |
| Delete | the author, or a role that may delete the record |

A deleted comment is hidden, not erased: backups and the database keep it.

## API

```http
GET    /api/v1/<object>/<id>/_comments           oldest first
POST   /api/v1/<object>/<id>/_comments           {"body": "..."}  → 201
PATCH  /api/v1/<object>/<id>/_comments/<comment> {"body": "..."}
DELETE /api/v1/<object>/<id>/_comments/<comment> → 204
```

A comment has `id`, `author` (`id`, `email`, `name`), `body`, `mentions` (emails),
`created_at`, `edited_at` and `mine` (written by the caller). Errors: `PL008` (empty or over
5000 characters), `PL015` (no such comment), `PL016` (not yours), `PL017` (mention),
`PL018` (comments are off). Agents do not write comments on
a real database (D-176).
