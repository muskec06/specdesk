# Phase 23 / 02a — Amounts in more than one currency

**Goal:** An offer in euro and one in dollar stand in the same list, and a total is still right.

**Tasks**

- Spec: an object names the field that holds the currency of its amounts (D-248), app.yaml lists the `currencies`; without them all stays as it is now.
- Rates with a date, kept as records in the app and typed or imported by people. No outside service.
- Forms, lists, print and text form show the currency of the record; reports, tiles and totals convert to the app's currency at the rate of the record's day, and say so.
- A missing rate is an error with a place, never a silent 1.

**Done when:** a report over three currencies matches a sum done by hand; an app without `currencies` has the same goldens as before.

**Out of scope:** rates from a service; gains and losses on rates; the studio, sample rates, board sums and activity (02b).
