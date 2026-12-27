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
`specdesk scaffold` without arguments prints the whole syntax.

### From a sheet you have

If the lists live in CSV or Excel files, start from those. Say `books.csv` holds

```csv
Title,Author,Pages
Fjord,Ann Lie,120
Cedar,Bo Ek,310
```

and `loans.csv` holds

```csv
Book,Member name,Due
Fjord,Mia,24.12.2026
Fjord,Tom,02.01.2027
```

One command makes an app of both:

```bash
specdesk scaffold app shelf --from books.csv --from loans.csv --roles librarian,member
```

```text
created shelf
books: title:text!, author:text, pages:int! (2 rows)
loans: book:link>books, member_name:text!, due:date! (2 rows)
...
```

Every sheet becomes an object: types, options, required and unique fields are proposed from the
cells, and a column that names records of another sheet becomes a link. The output ends with the
commands that import the rows once the database is there:

```bash
specdesk db apply shelf --pglite .data/shelf
specdesk admin init shelf --email you@example.com --pglite .data/shelf
specdesk data import shelf books books.csv --pglite .data/shelf --user you@example.com
specdesk data import shelf loans loans.csv --pglite .data/shelf --user you@example.com
```

For an app you have,
`specdesk scaffold object <dir> --from <file> --dry-run` shows the proposal and writes nothing.
It is made from the rows of today: read the YAML before you go on.

### Or start from a database you have

The tables of a PostgreSQL database (12 or later) become an app in the same way:

```bash
export OLD_DB=postgresql://reader:secret@db.example.com:5432/shop
specdesk scaffold app shop --from-db OLD_DB --roles office
```

Give the address itself or, as here, the name of a variable that holds it: then the password is not in the
list of running programs. It is never written to a file or shown. The database is only read, in one
read-only transaction, and only its tables are looked at, not their rows. `--schema sales` reads another
schema than `public`, `--tables orders,order_items` only some tables.

- Foreign keys become links, enums and checks like `kind in ('firm', 'person')` options, `qty > 0` a limit;
  not null, unique, defaults and comments go along. Amounts named like one (`price`, `total`) become money.
- A table whose rows are part of a record, such as `order_items` of `orders`, becomes a table in that object.
- Numbers the database gives (`id serial`) are left out: every record has an id of its own.
- What has no match is listed with the reason: `json`, files, keys of several columns, rules between columns.

`specdesk scaffold object <dir> --from-db OLD_DB --dry-run` shows what it would add to an app you have.
Every role gets every right at first: narrow `permissions` before others use the app.

This tutorial goes on with `library`.

## 2. Check it

```bash
specdesk check library
```

```text
ok library: 3 objects, 9 fields, 2 views
```

The third object is `note`, the example that `scaffold app` puts into a new app. Delete
`objects/note.yaml` and take `note` out of the menu in `views/_app.yaml` when you do not want it.

A mistake is reported with its location, a code and a hint, for example a link to an
object that does not exist yet:

```text
library/objects/loan.yaml:4 SD030 link target 'book' not found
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

Open **Studio** in the menu. Add a field to `book`, or open **Views → Book** and add it to the
columns of the list (a new field is not in them by itself). **Save** writes the same YAML files you
created with `scaffold`; the box at the top shows the change of the database that is due, and
**Apply** makes it. For a form with sections pick **Form** in **Add view…** first, then **Add
layout**.

Edits made in an editor or by an agent appear in the studio too. The running app takes them with the
next **Apply** or **Save** in the studio, or when `serve` starts again. A whole app can be made this way: see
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
  if (typeof doc['due'] === 'string' && doc['due'] < ctx.today)
    ctx.fail('due', 'LN001', 'the due date is in the past');
}
```

Stop `serve` and start it again: hooks are read at the start. Then make a loan with a due date in the
past; the form shows your message at the field and saves nothing.

Next: the [concepts](concepts.md) behind these files.
