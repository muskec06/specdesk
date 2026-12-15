# examples/inventory — second reference app

Built by a Sonnet subagent in faz-9/08b only through the MCP tools (shell bridge
`packages/evals/dist/agent-cli.js`, brief in `packages/evals/builds/inventory.yaml`). It shows
that the core carries a second domain; `examples/purchasing` stays the main fixture.

Warehouses, items, stock moves with lines and a draft → submitted → done workflow (managers
are notified on submit), a hook for the warehouse rules, two report views and an overview
dashboard. Contacts come from the bundled `contacts` package (supplier on a move).

```bash
pnpm specdesk check examples/inventory
pnpm specdesk render --text examples/inventory /p/overview
```

## Build log

| Measure | Value |
| --- | --- |
| Tool calls | 32 of 80 (10 spec_write, 8 data, 3 schema, 2 spec_patch, 2 add_package, ...) |
| Tool errors | 7 (mostly intermediate checks while files were written one by one) |
| Tokens | 22.3k (context growth plus output) |
| Wall time | 104 s |
| Acceptance | 3 of 4 checks; the new form showed no status (platform gap 1 below, fixed) |

Manual changes after the agent: the hook got types and error codes (INV001–INV002; INV003 became `gt: 0` in faz-10/04); the
app got a package name and a hooks tsconfig. No spec file was changed by hand.

## Gaps found

Fixed in faz-9/08b:
1. The new-record form showed the workflow field empty, while the server stores the initial
   state on insert. The form now shows the initial state.
2. `hook_write` printed Node's ExperimentalWarning, which reads like an error. Silenced.

For the next phase (larger):
3. ~~Reports cannot group or sum child-table rows, and there are no signed or conditional
   measures.~~ Done in faz-10/01 and 10/02: `stock_balance` groups by
   `to_warehouse|-from_warehouse` and `lines.item`, with `where kind=…` measures.
4. ~~Link values must be record ids.~~ Done in faz-10/03: a link takes an id, record name,
   title or unique value (`item: B-10`) in the API, data tools and imports.
5. ~~`data transition` needs the current version.~~ Done in faz-10/03: without a version it
   runs on the latest, and `id` may be the record name. A rerun build (round 2) copied no ids.
6. ~~The menu takes objects and pages only.~~ Done in faz-10/04: `stock_move/stock_balance`.
7. ~~No exclusive minimum.~~ Done in faz-10/04: `quantity: {gt: 0}`.
8. `spec_write` of `app.yaml` after `scaffold app` dropped `currency` (now reported, after
   the fact); the scaffolded sample `note` uses roles the agent then replaces (SD036).
9. ~~Guide/schema wording for dashboard blocks.~~ Done in faz-10/04.
10. ~~A package object appears as a loose menu entry.~~ Done in faz-10/04: it joins the group
    of the objects that link to it (`contact` beside the moves).
