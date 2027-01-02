# Reference: CLI

<!-- Generated from the CLI usage texts by packages/cli/src/reference.ts; do not edit. -->

From source, run `pnpm specdesk <command>`; in the container, `node /opt/specdesk/bin/specdesk.js <command>`.

## Commands

```text
usage: specdesk <command>
  check <dir> [--json] [--all]   validate the app spec in <dir>
  explain [<code>]               explain a diagnostic code (no code: list all)
  guide                          the agent guide (llms.txt): layout, loop, tools, codes
  schema [views|workflow|hooks|signals|routes]
                                 print the spec language, or one part of it, in short
  scaffold app <dir> | object <dir> <name> --fields "code:text!,qty:decimal"
                                 start an app or an object (run for the field syntax)
  package new|check <dir>        start or check a package (objects, views, hooks to reuse)
  add <app> <package>[@<range>]  use a package in an app (app.yaml use), then check
  db plan|apply <dir> [--pglite <path>] [--allow-destructive] [--sql]
  db move <dir> <object>.<field> <old>=<new> [...] --user <email>   (records with an option that goes)
  db number <dir> <object> [--pglite <path>]   (numbers for records from before naming)
  db names <dir> [--give <old>=<object>]   (what stands under names nobody has)
  db verify [--pglite <path>]   (was the history changed in the database itself?)
                                 migrate a database to the spec (or DATABASE_URL)
  upgrade <dir> --check [--pglite <path>]
                                 what upgrading the database would change; changes nothing
  admin <command>                tenants, users, members, API keys (run for usage)
  render --text <dir> [<route>] [--as <role>] [--lang tr]
                                 print a screen as text (sample data unless --pglite --user); a report with --pdf <file>
  print <dir> <object> <id|@n> --out <file> [--view <name>] [--format zpl [--dpi 300]] [--lang tr] [--paper Letter]
                                 a record's print format as PDF, or ZPL for a label printer (sample data unless --pglite --user)
  jobs list|run <dir> [<name>]   scheduled jobs: next runs, or run one now
  data export|import <dir> <object> [<file.csv>] --user <email>
                                 rows to CSV/JSON, or CSV into the app (run for options)
  data insert|update|copy|transition|attach <dir> <object> ...   one record, also at a server
  route <dir> [<name>] [--values <json>]   ask or try a route of hooks/_routes.ts (sample data unless --user or --server)
  i18n export|import <dir> --lang <l>
                                 texts as CSV for translators, or the CSV back into the spec
  openapi <dir>                  print the OpenAPI 3.1 document of the REST API
  types <dir>                    hooks/_types.d.ts: the fields of each object, for typed hooks
  mcp <dir> [--pglite <path> --user <email>]
                                 serve the app as MCP tools over stdio (for agents)
  serve <dir> [--pglite <path>] [--port <n>] [--host <addr>] [--migrate]
                                 serve the REST API at /api/v1 (or DATABASE_URL)
  --version
```

## scaffold

```text
usage: specdesk scaffold app <dir> [--roles a,b] [--from <sheet.xlsx|.csv> ...]
       specdesk scaffold object <dir> <name> --fields "<f>,<f>,..."
  field: name:type  then  >target (link)  =a|b|c (select)  ! (required)
  e.g. "code:text!,qty:decimal,supplier:link>supplier!,status:select=draft|done"
       specdesk scaffold object <dir> [<name>] --from <sheet.xlsx|.csv> ... [--dry-run]
  --from: fields, options and links are proposed from the columns, one object per sheet
       specdesk scaffold app|object <dir> --from-db <postgresql://...|VARIABLE>
                [--schema public] [--tables a,b] [--dry-run]
  --from-db: one object per table of a PostgreSQL database, which is only read
       specdesk scaffold hook <dir> <object> <event> <name>
       specdesk scaffold workflow <dir> <object> --states "a > b | c" [--field status]
  one that is there: without --states its line; a changed line keeps the roles of steps that stay
  or as one draws it: --states "draft > send:sent > accept:accepted | decline:declined, declined > again:draft"
       specdesk scaffold component <dir> <name> [--page | --widget | --edits | --signal <signal>]
```

## package, add

```text
usage: specdesk package new <dir> [--name <name>]   start a package (specdesk.yaml)
       specdesk package check <dir>                 check a package on its own
       specdesk add <app> <package>[@<range>]       use a package in an app
  a package is found in <app>/packages/<name>/, node_modules, or given as ./path
```

## db

```text
usage: specdesk db <plan|apply> <dir> [--pglite <path>] [--allow-destructive] [--sql]
       specdesk db number <dir> <object> [--pglite <path>]   (for records from before naming)
       specdesk db apply <dir> --move <object>.<field>:<old>=<new>[,<field>=<value>] --fill <object>.<field>=<value> --user <email>   (the records with it, in one go; db plan with the same tries it)
       specdesk db move <dir> <object>.<field> <old>=<new> [...] [--set <field>=<value>] --user <email> [--dry-run]   (options that go; =<value> fills empty ones)
       specdesk db names <dir> [--give <old>=<object>] [--give <object>.<old>=<field>]   (what stands under names nobody has, after a rename by specdesk 0.2)
       specdesk db verify [--pglite <path>]   (was the history changed in the database itself?)
  database: --pglite <path> (local file database) or DATABASE_URL
```

## upgrade

```text
usage: specdesk upgrade <dir> --check [--pglite <path>]
  reports what upgrading the database to this specdesk would change; changes nothing
  database: --pglite <path> (local file database) or DATABASE_URL
  exit code: 0 up to date, 1 changes pending (apply with db apply or serve --migrate)
```

## admin

```text
usage: specdesk admin <command> [--pglite <path>] (or DATABASE_URL)
  init <app-dir> --email <e> [--tenant <name>] [--lang <l>] [--roles a,b]   first run: tenant + admin,
      with every app role, or the ones of --roles
  backup <app-dir> --out <file> [--files <dir>]   database + attachments in one file
  restore <app-dir> <file> [--files <dir>]        into an empty database (files: FILES_DIR)
  take-out <app-dir> --out <file.zip> [--tenant <id>]   everything of one organisation
  backups [<dir>]                                 backup files (default BACKUP_DIR), newest first
  emails <app-dir> [on|off <object>.<email> --user <admin>] [--apply]   automatic emails: what leaves, on or off
  keeping <app-dir> [on|off <object> --user <admin>] [--apply]   records past their keeping time, on or off
      on: prints what it would do; --apply turns it on
  organisation [<key>=<text> ...] [--logo <file>|none] --user <admin>   name, address, tax_no, phone, email, website
  sign-in <app-dir> [--second-step a,b|everybody|none] [--new-device-mail on|off] --user <admin>
  create-tenant <name>
  create-user <email> [--name <full name>] [--lang <l>]   password from SPECDESK_PASSWORD or --password
  set-password <email>                       from SPECDESK_PASSWORD or --password, else a new one
  add-member <tenant-id> <email> <role,role> [--lang <l>] [--shared]   shared: an account of another tenant
  invite <app-dir> <email> --roles a,b [--name <n>] [--lang <l>] [--tenant <id>]   a link to choose a password
  reset-second-step <email>                  for an admin without device and recovery codes
  create-key <tenant-id> <email> [--roles a,b] [--key-name <n>] [--days <n>] [--agent]
  integration add <tenant-id> <name> --roles a,b [--read objs] [--write objs]
      [--days <n>] [--rate <requests/min>]   rate: requests a minute, else 429
  integration list|rotate|revoke <tenant-id> [<name>]   keys of outside systems
  outbox [--status queued|sent|failed]   emails: newest 50 with attempts and last error
  outbox --show <id>                      one email as it reads
  webhooks [--status queued|sent|failed] webhook deliveries with the last response or error
  outbox-retry <id|failed>                queue failed emails and webhooks again
```

## serve

```text
usage: specdesk serve <dir> [--pglite <path>] [--port <n>] [--host <addr>] [--migrate] [--api-only] [--files <dir>] [--studio [--studio-role <role>]] [--print-config] [--demo]  (settings: docs/site/deploy.md)
```

## render

```text
usage: specdesk render --text <dir> <route> [--pglite <path> --user <email> [--tenant <id>] | --server <url>] [--as <role>] [--lang en|tr]
```

## print

```text
usage: specdesk print <dir> <object> <id|@n> --out <file> [--view <name>] [--format zpl [--dpi 300]] [--lang tr] [--paper Letter] [--pglite <path> --user <email>]
```

## data

```text
usage: specdesk data export <dir> <object> --user <email> [--filter <query>] [--format csv|json|xlsx]
         [--columns a,b] [--lines <table>] [--names] [--lang tr] [--out <file>] [--pglite <path>]
         or --server <url> in place of --user, with an API key in SPECDESK_TOKEN
  export: every row the user may read (filter: list query, e.g. "status=draft&sort=-order_date");
  CSV headers are field labels (--names: field names); without --out the rows go to stdout
  --lines: a row for each row of that table field, its record in front (--columns name,items.qty); json: a list in the record
       specdesk data import <dir> <object> <file.csv|.xlsx> --user <email> [--upsert <field>] [--sheet <name>] [--under-way] [--leave <column>] [--dry-run]
  --leave: a column of the file that no field has (again for each one)
  --under-way (an admin): new records in the state the file says, with what steps fill in; no step runs
         or --server <url> in place of --user, with an API key in SPECDESK_TOKEN
  import: columns by field name or label; all rows or none (problems as file:line field CODE)
       specdesk data import <dir> --from-db <postgresql://...|VARIABLE> --user <email>
         [--schema public] [--tables a,b] [--map <table>[.<column>]=<object|field>,...] [--dry-run]
  --from-db: the rows of a PostgreSQL database whose tables the app was made from (scaffold --from-db);
  each object whole or not at all; a row that was moved before is not moved again
       specdesk data seed <dir> <object> --count <n> --user <email> [--pool <n>] [--pglite <path>]
  seed: n generated records written in bulk (performance checks; no hooks, audit or naming)
       specdesk data imports <dir> <object> --user <email>   (the files read into it, newest first)
       specdesk data undo <dir> <object> <import|last> --user <email>
  undo: deletes what the import added and puts back what it changed, all or nothing; what was changed since is in the way
  both also with --server <url> in place of --user, with an API key in SPECDESK_TOKEN
       specdesk data saved <dir> [<address>] --user <email> [--pglite <path>]   (without an address: what the person has)
         "/<object>?<filter>" --name <text> [--shared] [--default] [--columns a,b]   a saved list; the same name again changes it
         "/<object>/views/<report>?<filter>" --every day|week|month [--attach xlsx|pdf] [--skip-empty]   the report by email
         "/<object>/views/<calendar>?<filter>"   an address for other calendar programs, shown once
         --show <id> [--at <day>]   a report email as on its next day, or another, with the numbers of today; --remove <id>
       specdesk data insert <dir> <object> --values <json> --user <email>
       specdesk data update <dir> <object> <record> --values <json> --user <email>
       specdesk data copy <dir> <object> <record> --user <email> [--values <json>]   (a new one from it, as the button does)
       specdesk data amend <dir> <object> <record> --user <email> [--values <json>]   (a correction in place of a closed one)
  values: by field name; a link by number, title or unique value of its record: {"machine":"Lathe"}; an option by value or label; a time without an offset is on the clock of the app, a day also as 05.01.2027, an amount as 1.250,50
       specdesk data remove <dir> <object> <record> --user <email>   (with its parts)
       specdesk data restore <dir> <object> <record> --user <email>   (a deleted one, with its parts)
       specdesk data transition <dir> <object> <record> <transition> --user <email> [--values <json>]
       specdesk data send <dir> <signal> <record|key> <value> --server <url>   (a live value)
       specdesk data attach <dir> <object> <record> <field> <file> --user <email> [--files <dir>]
       specdesk data silence <dir> <signal|object> <record|key> [--server <url>]   (where a person silences its alerts)
  record: its number, title, unique value, id or @n (the n-th of its list); in place of --user: --server <url>, with an API key in SPECDESK_TOKEN,
  for a server that runs (a --pglite folder is open in one program at a time)
  --dry-run: tried and taken back: what would change, who would hear of it; --at <2026-10-05T07:00> as if it were then (without --dry-run: --pglite only)
  --tenant <id> with every data command: which organisation, for a user of several
```

## i18n

```text
usage: specdesk i18n export <dir> --lang <l> [--missing] [--out <file.csv>]
       specdesk i18n import <dir> <file.csv> --lang <l> [--dry-run]
CSV columns: key (file#path), source (default language), translation (<l>)
```

## jobs

```text
usage: specdesk jobs <list|run> <dir> [<name>] [--pglite <path>] [--at <time>] [--dry-run|--apply]
  list: jobs of the app, its reminders, dated emails and watches, with their next run (UTC) and, with a database, the last run
  run <name>: run a job now for every tenant (database: --pglite <path> or DATABASE_URL)
  run reminders | run watches: who would hear what, in their language; --apply tells them
  --at <2026-10-05T07:00>: as if it were then; tried and taken back, as with --dry-run (kept with --apply, --pglite only)
  --since <2026-12-01>: reminders, also those since that day that came too late to go by themselves
  --only <object>[.<rule>], --tenant <id>: reminders of one object or rule, of one organisation
```

## mcp

```text
usage: specdesk mcp <dir> [--pglite <path>] [--user <email>] [--allow-apply] [--agent]
```
