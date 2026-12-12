# specdesk progress report — 2026-12-12 — Phase 3 phase end

## Summary
Phase 3 is done: every spec object gets a usable web UI with no configuration (sign-in, role
navigation, palette, keyboard lists with typed filters, forms with link picker, child grid, field
errors, conflicts, history), served by `specdesk serve` and printable as text for agents.

## Completed steps (this period)
| Step | Commit | One sentence |
| --- | --- | --- |
| 05-list-view | 51e78eb | TanStack table over the list view model; URL = query-language string; states and keys. |
| 06-form-view | 04364b3 | Create/edit/delete, PATCH + version, DA004 reload, leave guard, Ctrl/⌘S, history. |
| 07-link-and-table-editors | 3f1c3ae | Combobox link picker (records and members), child row grid with cell errors. |
| 08-ui-e2e | 7c81cd6 | HTTP scenario on a real server, more goldens, nightly Playwright smoke, AA tokens. |
| 09-faz-4-plani | (this push) | Phase 4 steps, view spec format (D-052), saved filters storage (D-053). |

## Metrics
| Metric | Value | Previous | Target |
| --- | --- | --- | --- |
| Tests / status | 282 / green (+ nightly PG + browser smoke) | 236 / green | green |
| UI bundle (gzip, app + vendor) | ~67 KB + ~104 KB | ~125 KB total | < 300 KB |
| `render --text` form screen | 0.4–0.9 KB | – | small |
| Agent eval: tokens per task / success rate | – (Phase 6) | – | – |

## New decisions
- D-047 SPA in `serve`; D-048 list URL/keys; D-049 form saves; D-050 picker/child rows;
  D-051 ui-e2e + nightly smoke; D-052 view spec format; D-053 saved filters as platform data.

## Accessibility pass
- Every widget labelled (cells: column + row), errors via `aria-describedby`, `aria-required`;
  roving row focus, ARIA comboboxes, Radix dialogs; tokens tested ≥ 4.5:1 (success/warning fixed).

## Risks and open questions
- Native selects in forms are plain next to Radix menus → restyle in Phase 4 views if needed.
- `today` default and datetime editing use UTC → per-user time zone with i18n (Phase 8).
- License still provisional (D-007) → user decides.

## Next
- Phase 4: 01 view spec, 02 configured list/form, 03 saved filters + bulk, 04 kanban.
- Needed from the user: nothing blocking.
