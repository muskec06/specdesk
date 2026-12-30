# Phase 38 / 03 — A hook knows its fields

**Goal:** The types a hook works with come from the spec, so a wrong field or object name is a compile error and not a bug found at run
time.

**Known before:** decimals and money travel as strings (D-022), so they are `string` in the types, not `number`. Nothing is generated for
the running app (D-005); this file is for the compiler and the editor only, the server never reads it. That needs a decision line.

**Tasks**

- `specdesk types <app-dir>` writes `hooks/_types.d.ts`: one interface per object (text, date, decimal and money fields as `string`, `int`
  as `number`, select fields as the union of their options, links as the id, tables as an array of the child interface, optional fields
  with `null`) and an `Objects` map from object name to interface. Fields of packages and `extend` files are in it.
- `HookContext` takes the map and the object name as type parameters with defaults that give today's untyped contract:
  `ctx.records.get`, `list`, `insert` and `update` are then typed by the object name, and `ctx.fail` takes only fields of the object.
- `specdesk check` says when `_types.d.ts` is older than the spec (one line, with the command that writes it), and nothing when an app
  has none; `scaffold` and the studio's apply write it where it is there.
- The hooks of `examples/purchasing` use the types; `examples/helpdesk` stays untyped on purpose.
- The hook reference shows the typed form first.

**Done when:** in a test, a purchasing hook that reads a field the object does not have fails `tsc`, the untyped example still compiles, a
sum of two money fields with `+` does not pass as a number, and `check` reports a stale `_types.d.ts` after a field is added.

**Out of scope:** types for components and views; checking values at run time against the types; a typed client for the REST API.
