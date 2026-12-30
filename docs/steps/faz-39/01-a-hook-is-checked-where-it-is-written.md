# Phase 39 / 01 — A hook is checked where it is written

**Goal:** a wrong field in a hook is told by `check` and by the write tools, not by the first person who saves a record.

**Why:** in the eval `tool-loans` two models wrote right hooks, but neither used the types that lay beside them; one did not compile. In
the acceptance run `tsc` found every wrong name, `specdesk check` said ok to the same file, and `tsc` itself needed a link to
`@specdesk/core` made by hand.

**Tasks**

- `specdesk check --types`: compiles `hooks/*.ts` against the types of the spec in memory, with the types of `@specdesk/core` the
  command line brings; no tsconfig, no install. Each error as `file:line HK005 message` with the nearest name.
- `hook_write` (MCP) and the studio do so for the file they write, as a warning; a hook without types is checked where the names are texts.
- `schema hooks` and `objects` say that the types are there; `scaffold hook` writes a typed stub in every app.
- Measure what it costs; below two seconds for the examples, or only on request.

**Done when:** a hook with a wrong field is told with its line by `check --types` and `hook_write` in an app that has no node_modules.

**Out of scope:** checks at the start of the server; other rules of TypeScript than names and types.
