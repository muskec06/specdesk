# examples/workshop — values that move

Machines, their faults, and how fast and how warm each machine is right now. Speed and temperature are signals: no field, no
history, only the newest value (docs/site/signals.md). The page shows them in a chart and in a component of the app,
`components/machine_wall`, which says in words when a machine is too hot, stands still, or nothing is heard of it.

`/p/heat` is a page that is code, for a screen on the wall: `components/heat_lines` draws a growing line for every machine with uPlot, a
library of the app's own (package.json).

The chief is told when a machine stays above its own highest temperature for a minute, or stopped for five, once, and when it
is well again (`alerts` in app.yaml). On the page of a machine they can silence that for some hours, while it is repaired.

```bash
pnpm specdesk check examples/workshop
pnpm specdesk serve examples/workshop --demo
pnpm specdesk render --text examples/workshop /p/home
```

In the demo the values come from `sample` and move by themselves. For a server of your own, `send.mjs` is a source in a few
lines; give it an API key with the role `sensor`.
