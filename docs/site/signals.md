# Signals: values that change often

A temperature, a position or the length of a queue changes every few seconds. As a field each change would be a save with
its history. A signal has no table: only the newest value of each key is kept, in the memory of the server.

```yaml
# app.yaml
roles: [chief, fitter, sensor]
signals:
  temperature:
    type: decimal # int, decimal, bool, select (with options) or text
    unit: °C
    of: machine # each key is a machine
    write: [sensor]
    every: 5s
    stale_after: 1m
  queue: { type: int, read: [chief], write: [sensor] } # keys are short texts: counter-1
```

- With `of` a value is seen by those who may read that record, and by the roles in `read` only, if it is given. Without
  `of`, `read` says it alone. A role that may not read a signal does not find it in what `_spec` tells it.
- `write` is for the source: give it a role of its own that may read the object and nothing more.
- `every` (default 1s) is the least time between two values of one key. A value older than `stale_after` (default 1m, or
  three times `every`) counts as stale: a source that fell silent must not look alive.
- What has to be kept, counted or reported is a field or an object, not a signal.

`specdesk schema signals` lists the keys.

## In the studio

"Live values" under App makes and changes them by choice, and says beside each what is wrong. In the page editor a figure or a
chart takes one in "Records of", as `Live: <name>`; the preview shows the samples. One that a page still shows is not removed.

## Showing them

`kpi` and `chart` on a [page](pages.md) take a `signal` instead of an object:

```yaml
blocks:
  - kpi: { signal: temperature, filter: name=Press 1, marks: { danger: '>80', warning: '>70' } }
  - kpi: { signal: queue, key: counter-1 }
  - chart: { signal: temperature, chart: hbar, filter: hall=north, limit: 10 }
  - chart: { signal: temperature, chart: line, filter: name=Press 1 }
```

- A `kpi` and a `line` show one key: `key`, or with `of` the first record that `filter` finds. `bar` and `hbar` show many,
  by the names of the records (at most `limit`, 20 unless said), or of a signal without `of` whatever keys there are.
- Filters of the page narrow the records of `of` as they do in other blocks.
- `marks` are limits as in [reports and lists](pages.md): a sign stands before the number, so color never says it alone.
- A value older than `stale_after` is pale and says how old it is; one that never came is `—`.
- They are drawn anew at most once a second. A line has the points since the page was opened, at most 300.
- Where a proxy lets no stream through, the page asks every 10 seconds.
- `specdesk render --text` shows `sample`. With a database, `--server <address>` and an API key in `SPECDESK_TOKEN` it shows
  what that server has now.

## Sending values

A device, a script or a gateway sends them with an [API key](integrations.md) whose role is in `write`:

```http
POST /api/v1/_signals      Authorization: Bearer sdk_…

{"values": [
  {"signal": "temperature", "key": "0193…", "value": 21.5},
  {"signal": "queue", "key": "counter-1", "value": 4, "at": "2026-12-28T10:00:00Z"}
]}
```

```json
{ "data": { "taken": 2, "older": 0 } }
```

- Up to 1000 values at once. Send many in one request rather than one in each: a request asks the database who you are.
- `key` is the id of a record when the signal has `of`, else a text of at most 200 characters.
- `at` is when it was so; without it, now. One that is older than what is there is left out (`older`). A time more than a
  minute ahead is refused: the clock of the source is wrong.
- A wrong value does not keep the others out: `errors` names it (`values[3].key`, `DA023`) and the rest count. The answer
  is 422 when none was good.
- A key limited to objects sends only for those it may write (`--write machine`), and none of a signal without `of`.
  Agent keys send nothing.

## Reading them

```http
GET /api/v1/_signals?signal=temperature,queue
```

```json
{
  "data": [
    { "signal": "temperature", "key": "0193…", "value": 21.5, "at": "2026-12-28T10:00:00.000Z", "age": 1840, "stale": false }
  ]
}
```

`age` is in milliseconds by the clock of the server. `key=…` narrows to one key and may be given several times.

## Following them

The [stream of live updates](live.md) tells values too when it is asked to:

```http
GET /api/v1/_live?watch=temperature:0193…:0194…,queue
```

```text
event: signal
data: {"all":true,"values":[{"signal":"queue","key":"counter-1","value":4,"at":"…","age":1840,"stale":false}]}

event: signal
data: {"values":[{"signal":"queue","key":"counter-1","value":5,"at":"…","age":60,"stale":false}]}
```

- A signal alone means all of it that you may read, with keys only those; at most 200 entries. A key is percent-encoded in
  itself, and then again as part of the address.
- The first event has all there is (`all`), the later ones what is new, together about every 200 ms. `gone` names keys you
  may not see any more.
- A client that reads slowly gets the newest value of a key when it is ready, not the ones between.
- Rights are looked at again with every keep-alive (25 seconds): a role taken away ends the values, signing out the stream.
- To follow something else, open a second stream and close the first once the second is open.

## What is kept, and where

- Every server of a database has all values. They reach the others in batches with PostgreSQL `NOTIFY` on the channel
  `specdesk_signals`, about every 200 ms, and each key at most once in its `every`.
- A server that starts asks the others for what they have. When all of them stop, the values are gone until the source
  sends again.
- Without a database values stay and grow old; sending is refused (503 `AP503`). When it is back the servers tell each other
  what they missed.
- An organisation has room for 5000 keys. When it is full, stale ones make room for new keys; when all are fresh, a new key is
  refused.
- Backups, exports and the history know nothing of signals.
