# Phase 23 / 02b — Currencies in daily use

**Goal:** Currencies are set up without YAML, and an example shows them working.

**Tasks**

- Studio: `currencies` and `rates` in the app settings, `currency` of an object, `currency: app` of a money field (now in PLANNED of studio-coverage.test.ts).
- Sample data (`serve --demo`, `render`, preview) makes rates that cover its records, so reports over them work.
- An example app uses three currencies, with a report and a tile; pictures of both, light and dark.
- Boards: a column that mixes currencies shows its sum in the app's currency.
- History, activity and proposals show amounts with their sign.
- The amount editor of a form shows which currency is typed.
- A missing rate reads as a sentence on the screen (EN + TR), with a link to add the rate, not as an error code.
- An eval task: add a second currency to an app.

**Done when:** a person sets a second currency up in the studio and reads a converted report.

**Out of scope:** rates from a service; gains and losses on rates.
