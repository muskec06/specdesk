# Your first app

This tutorial builds a small library app: books and loans. Every command prints a short
result; errors name the file and line and suggest a fix.

## 1. Scaffold the app

```bash
specdesk scaffold app library --roles librarian,member
specdesk scaffold object library book --fields "title:text!,author:text,pages:int,status:select=available|lent"
specdesk scaffold object library loan --fields "book:link>book!,member_name:text!,due:date!"
```

Each `scaffold object` writes `objects/<name>.yaml`, a list view in `views/<name>.yaml`
and a menu entry in `views/_app.yaml`. In the field syntax `!` means required,
`>book` links to another object and `=a|b` lists the options of a select field.
`specdesk scaffold object` without arguments prints the whole syntax.

## 2. Check it

```bash
specdesk check library
```

```text
ok library: 3 objects, 9 fields, 2 views
```

A mistake is reported with its location, a code and a hint, for example a link to an
object that does not exist yet:

```text
library/objects/loan.yaml:3 SD030 link target 'book' not found
  hint: set 'to' to an object of this app or to 'user'
```

`specdesk explain SD030` tells more about any code.

## 3. Look at a screen without a browser

```bash
specdesk render --text library /book
```

```text
[list book] 5 of 5
| Title   | Author  | Pages | Status    |
| Fjord 5 | Cedar 5 |       | Available |
...
actions: new
selection: delete, set status
```

The text render uses sample data. It is how agents (and tests) check screens.

## 4. Serve it

```bash
specdesk admin init library --email you@example.com --pglite .data/library
specdesk serve library --pglite .data/library --migrate --studio
```

`admin init` creates the first tenant and an admin with every role of the app and
prints the password once. `--migrate` creates the tables; `--studio` turns on the
editor. Open the address that `serve` prints and sign in.

## 5. Change it in the studio

Open **Studio** in the menu. Add a field to `book`, reorder the columns of its list or
add a form section: the studio writes the same YAML files you created with `scaffold`,
shows the database change it will make and applies it when you confirm. Edits made in
an editor or by an agent appear in the studio too. A whole app can be made this way: see
[your first app in the studio](first-app-studio.md).

## 6. Add a rule

Rules that need code are hooks. This command binds one to `loan` and writes a stub:

```bash
specdesk scaffold hook library loan before_save check_due
```

It adds `hooks: { before_save: check_due }` to `objects/loan.yaml` and creates
`hooks/loan.ts`. Fill in the rule:

```ts
import type { HookContext, HookDoc } from '@specdesk/core';

export function check_due(ctx: HookContext, doc: HookDoc): void {
  const today = new Date().toISOString().slice(0, 10);
  if (typeof doc['due'] === 'string' && doc['due'] < today)
    ctx.fail('due', 'LN001', 'the due date is in the past');
}
```

Next: the [concepts](concepts.md) behind these files.
