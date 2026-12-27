# Phase 31 / 01 — A first spec from an existing database

**Goal:** An app over tables that exist begins with one command.

**Tasks**

- `specdesk scaffold --from-db <url>`: reads the catalogue of a PostgreSQL database (tables, columns, types, keys, unique, not null, checks of a list of values) and writes objects, links, selects and child tables; `--tables a,b` and `--schema`.
- Only reads: a read-only transaction, short time limits; the address with its password is never written to a file, a log or a message.
- Says what it left out and why (types without a match, keys of several columns); the result passes `check`.

**Done when:** a sample database of about ten tables gives an app that passes `check` and `db apply` without a hand on it.

**Out of scope:** its rows (02); MySQL, SQL Server and others; staying in step with the old database.
