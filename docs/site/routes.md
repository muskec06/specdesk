# Routes of your own

Every object has its routes: lists with filters, sums and groups (`_aggregate`), saves, steps, files. Sometimes that is not enough: one
answer out of several objects, or one call that writes a whole round of records. Such an address the app adds itself. app.yaml says
what it is, and a function in `hooks/_routes.ts` does the work:

```yaml
# app.yaml
routes:
  next_repairs:
    method: get # only reads; post may write
    roles: [chief, fitter]
    description: Machines with open faults, the worst first
    takes:
      hall: { type: select, options: [north, south] }
      limit: { type: int, default: 10, min: 1, max: 50 }
    gives:
      machine: { type: link, to: machine, required: true }
      open: { type: int, required: true }
      worst: { type: select, options: [runs, slow, stops], required: true }
    many: true # a list of such rows
```

```ts
// hooks/_routes.ts
import type { RouteContext } from '@specdesk/core';
import type { Objects, Routes } from './_types.d.ts';

export async function next_repairs(
  ctx: RouteContext<Objects>,
  takes: Routes['next_repairs']['takes'],
): Promise<Routes['next_repairs']['gives']> {
  const { rows } = await ctx.records.list('fault', { filter: { status: 'reported' } });
  // ...
}
```

It is asked at `/api/v1/_app/next_repairs?hall=north` with a session or an API key, like the other routes, and answers
`{ "data": [...] }`. `specdesk types <dir>` writes the types, `specdesk schema routes` lists the keys.

## What the platform does

- **Who asks.** The sign-in, the second step, the limits of a key and the organisation are as everywhere. Only the `roles` of the route
  call it. A key that is limited to some objects calls none: nobody could say which objects a function touches.
- **What comes in.** `takes` are fields, checked before the function runs: wrong type, past a limit, no option, a link to a record the
  caller may not read. All that is wrong is said at once (`422`). A name the route does not take is refused. What was not given is its `default` (`default: today` for a date), else
  `null`; an empty value counts as not given. In an address several options are `kinds=a,b`.
- **What goes out.** `gives` are fields too, and the answer has exactly these. A value beside them, a missing required one or a wrong type is a
  mistake of the function: the caller gets `500 AP501`, the log says which it was, and nothing leaves that nobody meant to give.
- **All or nothing.** The function runs in one transaction. An error takes back everything it wrote. With `method: get` the database itself
  refuses to write, so agent keys may ask such a route and a lost answer may be asked for again.
- **The description.** `/api/v1/openapi.json` has the route for those who may call it.

## The rights

`ctx.records` has the calls of a [hook](reference-hooks.md#hookrecords) (`specdesk schema hooks` shows the forms of `list`) with the rights of who asks: rows they may not see are not there, fields they
may not read are missing, and what they may not write is refused, with closed records, steps and checks as in a form. That goes for `readonly` fields too, also as values of a step.

Sometimes the work needs more than the caller may do: a `readonly` field that the route sets, or the number of free rooms for someone who may not read the bookings. That is
`ctx.fullAccess`: the same calls with full access. It has a name of its own so that it stands out when the code is read: what the function makes of
it is then no longer guarded by the spec. Both stay within the organisation.

`ctx.fail('due', 'WS001', { en: 'That day is over', tr: 'O gün geçti' })` refuses with a word at the field; `ctx.fail(null, ...)` without one.

## Asking another server

What a route needs may stand elsewhere: the price list of a supplier, the state of an order in the ERP. The servers it may ask stand in
app.yaml, the question in a function of its own, the `ask` of the route:

```yaml
# app.yaml
servers:
  maker:
    url: https://api.maker.example/v1 # or ${MAKER_URL}
    headers: { authorization: 'Bearer ${MAKER_KEY}' }
    timeout: 5s # for one answer; 10s unless said, at most 60s
routes:
  maker_notices:
    method: get
    roles: [chief, fitter]
    takes: { machine: { type: link, to: machine, required: true } }
    gives: { title: { type: text, required: true }, fault: { type: link, to: fault } }
    many: true
    ask: ask_maker
```

```ts
// hooks/_routes.ts
export async function ask_maker(ctx: AskContext<Objects>, takes: Routes['maker_notices']['takes']) {
  const machine = await ctx.records.get('machine', takes.machine);
  return ctx.ask<Notice[]>('maker', { path: '/notices', query: { type: machine?.name } });
}

export async function maker_notices(ctx: RouteContext<Objects>, takes: ..., asked: Notice[]) {
  // as above; `asked` is what ask_maker gave
}
```

- **First the question, then the transaction.** `ask` runs before it, so a slow server holds no record and no connection. Its `ctx.records`
  and `ctx.fullAccess` only read; what it returns is the third parameter of the function. Several questions at once: `Promise.all`. Two routes may name the same `ask`.
- **`ctx.ask(server, { path, query, method, body })`** gives the JSON of a `2xx` (text, when it is no JSON; `null` when there is nothing). With a
  `body` it is a `POST`; a route with `method: get` asks with `GET` alone. It goes only to the servers of app.yaml and below their address:
  a value of the caller belongs into `query`, or through `encodeURIComponent` into `path`. Redirects are not followed, an answer has at most 5 MB.
- **When there is no good answer** it throws. Who called the route reads `502 AP502` with what happened ("maker did not answer in time",
  "maker answered 503") and nothing is saved. A function that can go on without catches it: `e.reason` is `late`, `gone` (not reached), `status` (with
  `e.status` and `e.answer`), `wrong` (no JSON, too large) or `setup` (no address or key here).
  A `404` that means "not known" is often an answer: `if ((e as AskFault).status === 404) return [];` (`import type { AskFault } from '@specdesk/core'`).
- **Keys** come from the environment of the server. `specdesk check` refuses one that stands in the file (`RT004`), and no error or log has it. Private
  addresses are refused unless `WEBHOOK_ALLOW_PRIVATE=true`, as for [webhooks](webhooks.md).
- What the other server was told is not taken back when the function refuses afterwards. To tell it of a change, use a [webhook](webhooks.md): that goes out when the
  change is saved, and again until it arrives.

Without a network `specdesk route` is given the answers, and a question without one is told; `--ask` really asks. A function of a test gets them with `givenAnswers`
of `@specdesk/core`, as `send` of `runRoute`.

```bash
specdesk route my-app maker_notices --values '{"machine":"Lathe 1"}' --answers answers.json
# answers.json: { "maker GET /notices": [{ "title": "Grease the spindle" }] }, or { "maker": { "$fails": "late" } } (gone, wrong, 503)
```

## How long it may take

All of a route, its `ask` included, may take 30 seconds, or what its `timeout` says (up to `5m`). Then it is stopped: the caller gets `504 AP504`, nothing is saved,
and what the function still tries to write is refused. Only a loop that never waits for anything cannot be stopped.

## From a page and from the command line

A component of the app asks it with `useRoute` or calls it with `useCall`: [asking a route of the app](components.md#asking-a-route-of-the-app).

`specdesk route` runs one without a server, over sample data or as a user of a database:

```bash
specdesk route my-app                                    # the routes, what they take and give
specdesk route my-app next_repairs --values '{"limit":3}' --as fitter
specdesk route my-app inspect_hall --values '{"hall":"south","title":"Check the guard"}' \
  --pglite data --user ann@example.com
```

What a route with `method: post` wrote is told record by record and taken back; `--apply` keeps it. With `--server <url>` and an API key in
`SPECDESK_TOKEN` it is called at a server that runs; that takes nothing back, so a `post` needs `--apply` there. A mistake of the function is
told with its line. A link it takes may be given by the title of the record.

## Where it stands

- The function has the name of the route, or the one in `hook`. `specdesk check` tells a route without its function (`RT001`) and an
  exported function without a route (`RT002`): a helper stands there without `export`.
- As in hooks, time, chance and the network come from `ctx` and not from the machine (`HK003`).
- Packages bring no routes (`PK005`). The preview of the studio runs no code: there a route answers `501 AP011`.
- There is no route without an account. What people outside send comes through a [form](forms.md).

`examples/workshop` has all kinds: `next_repairs` reads, `inspect_hall` writes the same task for every machine of a hall, `maker_notices` asks another server.
