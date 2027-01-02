# examples/workshop — values that move

Machines, their faults, and how fast and how warm each machine is right now. Speed and temperature are signals: no field, no
history, only the newest value (docs/site/signals.md). The page shows them in a chart and in a component of the app,
`components/machine_wall`, which says in words when a machine is too hot, stands still, or nothing is heard of it.

`/p/heat` is a page that is code, for a screen on the wall: `components/heat_lines` draws a growing line for every machine with uPlot, a
library of the app's own (package.json).

`/p/hall` is such a page inside the menu: `components/hall_plan` draws each hall from above with its machines where they stand
(`place_x`, `place_y` of the machine, in metres). A machine opens a panel with its values, its open faults and their next step.

The chief is told when a machine stays above its own highest temperature for a minute, or stopped for five, once, and when it
is well again (`alerts` in app.yaml). On the page of a machine they can silence that for some hours, while it is repaired.

```bash
pnpm specdesk check examples/workshop
pnpm specdesk serve examples/workshop --demo
pnpm specdesk render --text examples/workshop /p/home
```

Three routes of its own (`routes` in app.yaml, `hooks/_routes.ts`): `GET /api/v1/_app/next_repairs` tells which fault of each machine
comes first, `POST /api/v1/_app/inspect_hall` writes the same task for every machine of a hall, all or none.
`/p/round` uses both: `components/hall_round` shows the one and calls the other. Without a server:

```bash
pnpm specdesk route examples/workshop inspect_hall --values '{"hall":"south","title":"Check the guard"}'
```

`GET /api/v1/_app/maker_notices?machine=<id>` asks the maker of the machine first (`servers` in app.yaml, `MAKER_URL` and `MAKER_KEY` in the
environment). Without a maker it is tried with given answers:

```bash
pnpm specdesk route examples/workshop maker_notices --values '{"machine":"Lathe 1"}' --answers examples/workshop/answers.json
```

In the demo the values come from `sample` and move by themselves. For a server of your own, `send.mjs` is a source in a few
lines; give it an API key with the role `sensor`.
