# Reference: MCP tools

<!-- Generated from specdesk mcp (tools/list) by packages/cli/src/reference.ts; do not edit. -->

`specdesk mcp <app-dir> [--pglite <path> --user <email>]` serves these tools over stdio. Without a database, `render` and `data` use sample data. On a real database (`DATABASE_URL`) `data` only reads: agents change records only in their own PGlite database. `?` marks an optional argument.

| Tool | What it does | Arguments |
| --- | --- | --- |
| `schema` | Spec language, by topic. | `topic?`: views\|workflow\|hooks |
| `check` | Check the spec: `file:line code message` lines. | `all?`: boolean |
| `objects` | Objects; with `object`: fields, permissions, hooks, transitions. | `object?`: string |
| `render` | A screen as text: /order/@1, /order/new. | `route`: string, `as?`: string, `lang?`: en\|tr |
| `explain` | Explain a code (none: list all). | `code?`: string |
| `scaffold` | Add an object (fields "a:text!,b:link\>x,c:select=p\|q", or from=file.csv), hook, workflow. | `kind`: object\|hook\|workflow, `object`: string, `fields?`: string, `from?`: string, `event?`: before_save\|after_save\|before_delete\|after_delete\|after_restore, `name?`: string, `states?`: string |
| `add_package` | Use a package (name[@range] or ./path); returns check. | `package`: string |
| `spec_write` | Write app.yaml, objects/*.yaml, views/*.yaml (empty deletes); returns check. | `path`: string, `yaml`: string, `dry_run?`: boolean, `replace?`: boolean |
| `spec_patch` | Patch a spec file: ops [{at: "fields.qty.min", set: 0}\|{at, remove: true}]; "x.-" adds. | `path`: string, `ops`: array, `dry_run?`: boolean |
| `hook_write` | Write hooks/\<object\|_shared\|_jobs\>.ts; returns check. | `path`: string, `code`: string, `dry_run?`: boolean |
| `db_plan` | Plan of db_apply. | `allow_destructive?`: boolean |
| `db_apply` | Migrate the database to the spec. | `allow_destructive?`: boolean |
| `data` | As user (or as=\<role\>): list (query a=b&sort=-x&q=words; object *: all; user), get, insert, update (+version), transition, amend (corrected copy), comment (values.body), import (csv or file); id/key; real DB: proposals (+reason). | `op`: list\|get\|insert\|update\|transition\|amend\|comment\|import, `object`: string, `id?`: string, `query?`: string, `values?`: object, `name?`: string, `version?`: number, `csv?`: string, `upsert?`: string, `dry_run?`: boolean, `reason?`: string, `as?`: string |
