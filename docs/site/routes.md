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
told with its line.

## Where it stands

- The function has the name of the route, or the one in `hook`. `specdesk check` tells a route without its function (`RT001`) and an
  exported function without a route (`RT002`): a helper stands there without `export`.
- As in hooks, time and chance come from `ctx` and not from the machine (`HK003`).
- Packages bring no routes (`PK005`). The preview of the studio runs no code: there a route answers `501 AP011`.
- There is no route without an account. What people outside send comes through a [form](forms.md).

`examples/workshop` has both kinds: `next_repairs` reads, `inspect_hall` writes the same task for every machine of a hall.
