# From a database you have

## The tables

The tables of a PostgreSQL database (12 or later) become an app with one command:

```bash
export OLD_DB=postgresql://reader:secret@db.example.com:5432/shop
specdesk scaffold app shop --from-db OLD_DB --roles office
```

Give the address itself or, as here, the name of a variable that holds it: then the password is not in the
list of running programs. It is never written to a file or shown. The database is only read, in one
read-only transaction, and only its tables are looked at, not their rows. `--schema sales` reads another
schema than `public`, `--tables orders,order_items` only some tables.

- Foreign keys become links, enums and checks like `kind in ('firm', 'person')` options, `qty > 0` a limit;
  not null, unique (also of several columns together), defaults and comments go along. Amounts named like one (`price`, `total`) become money.
- A table whose rows are part of a record, such as `order_items` of `orders`, becomes a table in that object.
- Numbers the database gives (`id serial`) are left out: every record has an id of its own.
- What has no match is listed with the reason: `json`, files, links by several columns, rules between columns.

`specdesk scaffold object <dir> --from-db OLD_DB --dry-run` shows what it would add to an app you have.
Every role gets every right at first: narrow `permissions` before others use the app.

## Their rows

Once `db apply` has made the new tables, one command moves the rows. Try it without writing first:

```bash
specdesk db apply shop --pglite .data/shop
specdesk admin init shop --email you@example.com --pglite .data/shop
specdesk data import shop --from-db OLD_DB --user you@example.com --pglite .data/shop --dry-run
specdesk data import shop --from-db OLD_DB --user you@example.com --pglite .data/shop
```

```text
customers: 400 row(s); 400 inserted (1.1 s)
orders: 2000 row(s), 4000 items; 2000 inserted (6.4 s)
not taken: customers.prefs: jsonb has no match
```

- Every row goes through the same rules and hooks as a record made by hand. An object goes in whole or not at
  all; what links to one with problems waits. A problem names table, key and column:
  `customers:17 email DV007 'email' is not a valid email`.
- Running it again brings only rows that are new in the old database. Rows moved before are not changed, and
  what was deleted here does not come back. The old database is told by its name and schema: do not rename it
  between two runs.
- Give the same `--schema` and `--tables` as for `scaffold`. When you gave an object or a field another name, say
  so: `--map customers=client,customers.kind=type`; `--map customers.fax=` leaves a column out.
- A field with a workflow keeps the state its row had; readonly fields, such as the day a step sets, come along when an admin moves the rows. A time without a zone is read on the app's clock.
- Emails to customers are not sent for moved rows; webhooks are, so switch them on afterwards.
- Each object is one entry under "Imports" and can be taken back there; its records are then in the trash, and
  another run leaves them there.
- Use a role of the old database that may only read (`GRANT SELECT`), not its superuser: rules its tables have of
  their own run with the rights of who reads them.
- When a row was made (`created_at`) becomes a field of its own (`order_created_at`): the record here is as old
  as the move.
- About 100,000 rows took 90 seconds with both databases on one server; the old database can go on working meanwhile.
