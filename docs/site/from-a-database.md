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
  not null, unique, defaults and comments go along. Amounts named like one (`price`, `total`) become money.
- A table whose rows are part of a record, such as `order_items` of `orders`, becomes a table in that object.
- Numbers the database gives (`id serial`) are left out: every record has an id of its own.
- What has no match is listed with the reason: `json`, files, keys of several columns, rules between columns.

`specdesk scaffold object <dir> --from-db OLD_DB --dry-run` shows what it would add to an app you have.
Every role gets every right at first: narrow `permissions` before others use the app.

