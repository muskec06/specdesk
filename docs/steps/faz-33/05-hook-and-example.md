# Phase 33 / 05 — A hook and an example

**Goal:** An own component shows signals too, and an example shows all of it.

**Tasks**

- `useSignal(name, key?)` for components, with value, age and whether it is old; the same rights and the same stream. `scaffold component --signal`; its text form gets the values as data.
- `examples/workshop`: machines and faults, signals for speed and temperature of each machine, a page and one own component. The demo makes the values itself, from `sample`.
- A script of a few lines that sends values, for the docs; page `docs/site/signals.md` with limits and what is lost at a restart.

**Done when:** the example starts with `serve --demo` and its values move; the core has no word of machines.

**Out of scope:** drivers for devices or MQTT; writing to devices.
