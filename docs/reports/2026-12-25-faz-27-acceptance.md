# Acceptance re-check — 2026-12-25 — before 0.3 (faz-27/05)

Product criteria of PROJECT.md §6.

## An agent builds an app in one session

One page of text, an app that is not in the repository (a training centre), one run each:

| Model  | Checks | Calls / tool errors | Tokens (whole conversation) |
| ------ | ------ | ------------------- | --------------------------- |
| Sonnet | 22/22  | 113 / 28            | 107 k                       |
| Haiku  | 22/22  | 66 / 8              | 106 k                       |

No correction by hand. Both could not express, and said so: an email the platform sends by itself to an
address in a record; a list of open sessions on a public form; a count of linked records without a hook.

## Speed (100 000 records, PostgreSQL in this container, p95)

| Measure                             | 0.2.0 rc (PGlite) | now             | Target    |
| ----------------------------------- | ----------------- | --------------- | --------- |
| list, first page                    | 45 ms             | 29 ms           | < 200 ms  |
| text search                         | 106 ms            | 76 ms           | < 200 ms  |
| report by supplier and month        | 103 ms            | 66 ms           | < 200 ms  |
| form with lines                     | 3 ms              | 5 ms            | < 200 ms  |
| first contentful paint, list        | 104 ms            | 164 ms          | < 1500 ms |
| list page with rows (browser)       | 180 ms            | 325 ms          | < 1500 ms |
| UI bundle at the start (gzip)       | 279.8 KB          | 254.4 KB        | < 265 KB  |

Databases and load differ (browser tests ran beside this run), so only the size of the numbers compares.
A quiet run with the helpdesk had the first paint at 136 ms and the rows at 294 ms: the list page is slower
than at 0.2.0, well inside its target.

## Usable without settings

- 22 screens and 3 dialogs, light and dark, desktop and phone: no finding by axe; daily path by keyboard.
- A short walk through purchasing, helpdesk and inventory (home, lists, new record, an empty form saved,
  views) found two things, both fixed: forms showed codes and field names instead of plain words, and
  the arrow keys scrolled the page instead of entering the list.
- Not tried: a full working day by a person, a real phone, a real screen reader.
