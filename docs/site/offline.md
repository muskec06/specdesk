# Working offline

Users can read what they opened before and write new records when there is no network. An app turns this on; it is
off by default, because records then stay on the user's device.

```yaml
offline: true # opened records stay readable for 7 days
# or
offline: { days: 14 } # 1 to 30
```

The app needs HTTPS (or localhost) and the web UI, see
[Installing the app](deploy.md#installing-the-app).

## What the user sees

Without a connection the app opens as usual with a line at the top: "Offline, as of Dec 22,
2026, 7:56 PM. New records are kept as drafts; nothing else can be saved." The time is that of the oldest answer on the screen. Lists,
records, boards, calendars, dashboards and reports show what they showed last. A list with another
filter or a record that was not opened before is missing; the line and the empty place say so.

On a weak network that neither answers nor fails, a kept answer is shown after about 6 seconds. A
server that is only slow with one request is waited for.

Buttons that change a record are not shown. Text typed into a form before the connection was lost stays in the
open form and can be saved when the server is back. The app looks for it every 10 seconds; a very
slow answer does not count as back.

## New records without a connection

"New" works offline too. The record is kept on the device as a draft, listed under "Drafts" in the menu,
and sent when the server answers. This also happens to a new record whose answer gets lost on the way.

- What the server refuses, such as a value that is taken by now, stays a draft with the reason. Open it, put
  it right and save.
- A draft becomes one record, however often it is sent: it carries a key
  (`Idempotency-Key`, a UUID), and the server answers the same key with the record it made. Any program can
  use the header for `POST /<object>`.
- The user's rights, the rules of the spec and hooks count at the time of sending; the record is created then.
- Links can be chosen from what was opened before. Files are added after the record was sent.
- Drafts stay for `days` and beyond, until they are sent or discarded, also when the session ends or the
  app is upgraded. Signing out deletes them and asks first. Someone else on the same device does not see them,
  but they are not encrypted either.

Existing records cannot be changed offline.

## What is on the device

- The answers of the server to what the user opened: records with the fields the user may read,
  comments, assignments, activity, names of linked records and of members, saved filters, and
  the app's spec as the user sees it. Files and pictures are not kept.
- At most 1,000 answers and about 20 million characters; the oldest go first. Nothing older than
  `days` is shown. It is deleted at the next start with a connection.
- They are in the browser's own storage (IndexedDB) for this site, **not encrypted** by
  specdesk. Someone who can use the unlocked device can read them. Use screen locks and disk
  encryption, or leave `offline` off for sensitive records.

## When it is deleted

- at sign-out, also without a connection; the session is then ended as soon as the server answers
- when the session has ended or was refused
- when another user signs in, or the user's roles or the app's spec changed
- at the next start after `offline` was removed from `app.yaml`
- for one record or object, when the server refuses it or the record is gone

A device that stays without a connection cannot learn that a user lost access. It shows what it has
for `days` at most. When only the rows a role may see changed (`where` or `only: own`), a kept
record goes when it is opened again with a connection, or after `days`.

