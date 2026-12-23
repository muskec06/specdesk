# Your first app in the studio

This page builds an app for lending equipment in the browser, without opening a file:
three objects, two roles, a workflow, a board, a report, a home page and a menu. The nightly
build does the same steps with a real browser.

## 1. Start

Two commands make an empty app and an admin; the third serves it with the studio on:

```bash
specdesk scaffold app loans
specdesk admin init loans --email you@example.com --pglite .data/loans
specdesk serve loans --pglite .data/loans --migrate --studio
```

Open the address `serve` prints, sign in with the password `admin init` printed and choose
**Studio** in the menu.

## 2. Clear the example and name the roles

- Open **Note** under Objects and press **Delete note**. Deleting an object takes its views
  and menu entries along; it is refused while another object still needs it.
- Open **App settings**, set the app name and write `admin, manager, staff` as roles. Press
  **Save**.

## 3. Make the objects

Choose **Studio** again, write `equipment` as the object name and press **Create object**. It
starts with a `name` field, which is also its title: the text links and record pages show.
Add the other fields with **Add field**. A field that needs a setting, like the options of a
select, opens it by itself; **Settings** opens the others.

| Object      | Fields                                                                                              |
| ----------- | --------------------------------------------------------------------------------------------------- |
| `equipment` | `category` (select `tool\|machine\|vehicle`), `available` (bool, default `true`)                    |
| `person`    | `email` (text, format email)                                                                        |
| `loan`      | `equipment` and `person` (links), `due` (date), `status` (select `asked\|lent\|returned`, default `asked`) |

A loan has no name of its own: remove `name` with **×** and give it a record number such as
`L-{YYYY}-{####}`. Save each object.

## 4. Apply

The box at the top lists what will change in the database. Deleting `note` drops its table, so
tick **Allow destructive steps** this once, then press **Apply**. From here on the objects are
in the menu and can be used.

## 5. Say who may do what

A new object gives every role every right. In **Permissions** of `loan`, take update and delete
from staff and set their rows to **Own rows only**; in `equipment` and `person` leave staff
only read.

Still in `loan`, press **Add workflow on status**. The studio writes the first transition,
from asked to lent; label it `Lend` and tick the role manager. Add `take_back` from lent to
returned for the manager as well. Now staff ask and the manager lends.

## 6. Views, home page and menu

- **Views → Loan**: press **Start with a list view**, then add a view named `board` of type
  Board and one named `by_equipment` of type Report, grouped by `equipment`.
- **Studio → New page**: a page named `home` replaces the start screen. Add a `kpi` block on
  `loan` with the condition _Status is Lent_, and a `list` block on `loan`.
- **App → Menu**: without a menu the app lists every object. Add a group to put loans first.

Views, pages and menus need no Apply; they are live after **Save**.

## 7. Use it

Give people a role and sign in as each. Stop the server first: only one process can open a
PGlite directory. `admin init` printed the tenant id.

```bash
specdesk admin create-user sam@example.com --name "Sam Staff" --password <password> --pglite .data/loans
specdesk admin add-member <tenant-id> sam@example.com staff --pglite .data/loans
```

Everything you did is in the files of `loans/`. `specdesk check loans` reads them, an agent or
an editor can go on from there, and git can keep their history.

Next: the [concepts](concepts.md) behind these files.
