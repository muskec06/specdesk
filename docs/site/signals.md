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
    decimals: 1 # always as many places shown; what comes is kept as it is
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

## Telling somebody

`alerts` tell people who are not looking at the page, with a notice in the app, and by email where
[mail](email.md) is set up:

```yaml
temperature:
  type: decimal
  of: machine
  write: [sensor]
  alerts:
    - { when: '>80', for: 1m, back: 5, to: [chief, keeper] }
    - { silent: 10m, to: chief }
```

- `when` is a limit of a number that it has to be past for as long as `for` says (default 1m, from 1s to 7d). `silent` is how
  long no value came. An alert has one of the two; there may be several, such as one for the boss after an hour.
- `when: '>max_temperature'` takes the limit from a number field of the record, so that each machine has its own. A record
  without one has no limit. Roles that are told must be able to read the field. A changed limit counts within half a minute.
- Of a choice or a yes/no signal `when` is the value itself: `{ when: stopped, for: 5m, to: chief }`, `{ when: false, to: chief }`.
- It is told once when it begins and once when it is over: when it has been well again for just as long. With `back: 5` well
  means 75 or less here: it is a distance, not a value (SG007 warns). A value that swings around its limit faster than that
  tells nobody twice.
- `to` names roles that may read the signal, and with `of` fields of the record that link to a user. Nobody is told of a
  record they may not read.
- What begins together is one notice: a gateway that fails tells of its machines once. It opens the record, or the list.
  After twelve notices of an alert within an hour the next ones are gathered and come every five minutes at most.
- Several servers on a database tell it once and count together, and a restart does not tell it again. They look every 5 seconds.
- An old value (`stale_after`) neither begins nor ends an alert about a limit. A source nobody has heard since the servers
  started is not known, so its silence is not told; an alert that was told before stays open.
- Who is told of a record, and sees all its values that have `alerts`, can silence it for 4 hours to 30 days, on the page of the record, for example while it is repaired.
  The page says who did and until when. Nobody is told then of any of its signals, not even that it is well again. What still
  lasts when the silence is over is told then, unless it was told before. Over the API it is `PUT /<object>/<id>/_silence
  {"hours": 4}`, for a signed-in person only.
- A signal without `of` is silenced on the page that shows it, for as long: a figure or a line its key, bars one of their
  keys, chosen first, or all they show then. Who is told of one of its alerts by role may do it, and silences all of them; who reads it sees beside the value who did and until when.
  Over the API: `GET /_silences` and `PUT /_silences/<signal> {"keys": ["counter-1"], "hours": 4}`, `null` to be told again.
- A block about records says too which of them are silenced, by whom and until when (`Press: Silenced by Ann until …`), to who
  may read the record; it is done on the page of the record. `GET /_silences` lists those records under their signal, by id.
- It is a notice and no more: no record is made and nothing is switched off. What is kept is for a person to decide.

## In the studio

"Live values" under App makes and changes them by choice, and says beside each what is wrong. In the page editor a figure or a
chart takes one in "Records of", as `Live: <name>`; the preview shows the samples. One that a page still shows is not removed.

## Showing them

The page of a record shows the values of its object without a word in the spec.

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
  Where the one key has no value, `render --text` names those there are; the studio offers them to choose from.
- Filters of the page narrow the records of `of` as they do in other blocks.
- `marks` are limits as in [reports and lists](pages.md): a sign stands before the number, so color never says it alone.
  With `of` a limit may be a number field of the record too: `marks: { danger: '>max_temperature' }`.
  Bars also take `above_peers: 20%`: [what stands out](pages.md#bars-that-stand-out) from the others now.
- A value older than `stale_after` is pale and says how old it is; one that never came is `—`.
- They are drawn anew at most once a second. A line has the points since the page was opened, at most 300.
- Where a proxy lets no stream through, the page asks every 10 seconds.
- `specdesk render --text` shows `sample`. With `--server <address>` and an API key in
  `SPECDESK_TOKEN` it shows what that server has now: its records and its values, as the user of the key sees them.

## In a component of the app

What no block shows, a [component](components.md) does. `useSignal` tells a view what a signal says now, and goes on
telling:

```tsx
const all = useSignal('temperature'); // every key this user may read
const one = useSignal('temperature', record.id); // one, or undefined
```

| Field   | What it is                                                                     |
| ------- | ------------------------------------------------------------------------------ |
| `key`   | the id of the record with `of`, else the text the source named it              |
| `value` | the bare value; `text` is the same with its unit, as the UI writes it          |
| `at`    | when it was so; `age` is how long ago, in milliseconds                         |
| `stale` | older than `stale_after`: say so, a source that fell silent must not look alive |

- It uses the stream of the tab and the rights of the user, like the blocks; the view is drawn at most once a second.
- For a signal the user may not read there are no values. One that is not in `app.yaml` is found by `check` (SG001).
- In `data.signals` each value has the same fields and the name of its `signal`.
- `signals(props, data)` in `components/<name>.ts` names the values for the text form, `[{ signal: 'temperature' }]`:
  `text` gets them as `data.signals`, and the view begins with them.

```sh
specdesk scaffold component my-app machine_wall --signal temperature
```

`examples/workshop` has all of this: machines with speed and temperature, a page with a chart, and a component of its own.
In a [demo](demo.md) signals with `sample` move by themselves, around their samples.

```sh
specdesk serve examples/workshop --demo
```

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

A source needs no library. This one, `examples/workshop/send.mjs`, tells a temperature for every machine every 5 seconds:

```js
const api = `${process.env.SPECDESK_URL}/api/v1`;
const headers = {
  authorization: `Bearer ${process.env.SPECDESK_TOKEN}`,
  'content-type': 'application/json',
};
const ask = async (path, init) => {
  const res = await fetch(api + path, { headers, ...init });
  const body = await res.json();
  if (body.errors) console.error(res.status, JSON.stringify(body.errors));
  return body.data;
};
const machines = (await ask('/machine?limit=100')) ?? [];

setInterval(async () => {
  // Read the device here.
  const values = machines.map((m) => ({
    signal: 'temperature',
    key: m.id,
    value: Math.round(600 + Math.random() * 100) / 10,
  }));
  const body = JSON.stringify({ values });
  // One that did not arrive is not sent again: the next one is newer.
  await ask('/_signals', { method: 'POST', body }).catch((e) => console.error(e.message));
}, 5000);
```

Make its key with a role that is in `write`:

```sh
specdesk admin integration add <tenant-id> hall-sensors --roles sensor
```

To try it, or from a shell script, the command line sends one value; a record is meant by its number or title:

```sh
SPECDESK_TOKEN=sdk_… specdesk data send . temperature "Lathe 3" 21.5 --server http://localhost:3000
```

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
- The first event has all there is (`all`). When that is much it says `more`, and the next ones go on until one does not.
  The later ones have what is new, together about every 200 ms. `gone` names keys you
  may not see any more.
- A client that reads slowly gets the newest value of a key when it is ready, not the ones between.
- Rights are looked at again with every keep-alive (25 seconds): a role taken away ends the values, signing out the stream.
- A person may have 50 streams open on a server, an organisation 1000; one more is refused (429 `AU007`). A tab needs one.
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

## How much it takes

Measured on 2026-12-28 on a machine with 4 CPUs (2.3 GHz) that also ran PostgreSQL, the source and the clients. Each key gets a
value a second, and every client follows all of them.

| Keys and clients | One process | Until a client has it (95%) | A save, median and 95% |
| --- | --- | --- | --- |
| nothing sent, 20 clients | 1% of a core | | 6 ms, 9 ms |
| 1,000 keys, 20 clients | 12% of a core | 0.22 s | 6 ms, 16 ms |
| 1,000 keys, 100 clients | 32% of a core | 0.28 s | 6 ms, 54 ms |
| 5,000 keys, 20 clients | 29% of a core | 0.28 s | 5 ms, 58 ms |

- With two processes a value sent to one is at the clients of the other within 0.42 s (95%), as it waits for two batches.
- Memory stayed level for ten minutes at about 210 MB. A client gets about 130 KB a second for 1,000 values.
- **The limit is keys times clients.** Up to about 20,000 values told a second in one process nobody who saves notices
  (7% slower on average); at 100,000 most saves are as quick as before, but one in twenty waits about 50 ms.
  Above that add a process: two at 100,000 made saves quicker again (95% within 30 ms).
- Followers count, not values sent: a page follows only the keys it shows.

To repeat it on Linux with an empty database (about 16 minutes; `SIGNAL_MINUTES=0` leaves out the long run):

```bash
DATABASE_URL=postgres://user:password@localhost:5432/empty_db node scripts/load-signals.mjs
```

`SIGNAL_KEYS`, `SIGNAL_CLIENTS` and `SIGNAL_SECONDS` change the steps. The nightly run of the repository reports the same table.
