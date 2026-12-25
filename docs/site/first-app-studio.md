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

Choose **Studio** again and write `Equipment` as the object name. Below it is a line per field;
an empty one is always there for the next. Write names as people read them (`Back by`): the
studio makes the name for the files (`back_by`) from it. The first line, `Name`, is also the
object's title: the text links and record pages show. Tick who **may change it** (admin and
manager) and who **may read it** (everyone), then press **Create and add another**; the roles
stay ticked. For the loan staff may change it too; press **Create object** to open it.

| Object    | Fields                                                                                                                                |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Equipment | Name, Category (Choice: `tool, machine, vehicle`), Available (Yes or no, default Yes)                                                      |
| Person    | Name, E-mail (E-mail)                                                                                                                  |
| Loan      | Equipment (Link → Equipment), Borrower (Link → Person), Back by (Date), all required; Status (Choice: `asked, lent, returned`)         |

A loan has no name of its own: write `Equipment` over `Name` in the first line, and give the
loan a record number such as `L-{YYYY}-{####}` when it opens.

For the borrower choose **→ Person**, the object you just made. **→ User (who signs in)** is another
thing: the people with an account. Until you press Apply the deleted `note` is still among the targets
and in the menu.

If your lists are in CSV or Excel files, choose them under **From a sheet** on the same page. The
studio shows an object for each sheet with the type of every column, and a link where a column
names the records of another sheet. Leave out what you do not need, tick the roles and press the
button: it writes the objects, migrates the database and brings all rows in.

## 4. Say who may do what

You chose who changes and who reads each object when you made it. **Permissions** has the
details: in the loan, untick Change and Delete for staff and set their rows to **Own rows only**.

Below it press **Add workflow on status**. The studio writes a transition from each option to
the next: label `to_lent` as `Lend` and `to_returned` as `Take back`, and tick the role manager
for both; tick admin too when you want to try the buttons yourself. Now staff ask and the manager lends. Press **Save**.

## 5. Views, home page and menu

The objects have no tables yet, but views and pages can already be made of them:

- **Views → Loan**: press **Start with a list view**, then pick Board in
  **Add view…**. Write `Loans by equipment` as the name and pick Report; group it by Equipment.
- **Studio → New page**: a page named `home` replaces the start screen. It starts with a text
  block: write your own words in it. Pick `loan` in
  **Add block for…** for a **Figure**, title it `Lent` and give it the condition _Status is Lent_; then choose the kind
  **List** and pick `loan` again.
- **App → Menu**: without a menu the app lists every object. Write a name in **New group
  heading**, pick what belongs to it in **Add group with…** and move it up to put loans first.

**Start with a list view** and **Create page** write at once; every other change waits for **Save**.

A menu group and a page can be **Shown to** some roles only. The preview draws the
real screen from your unsaved edits and sample records; nothing in it is saved. **View as** shows
it as one role sees it, **Text** gives its text form. Settings go by plain names; hold the mouse over one to see its key
in the YAML.

## 6. Apply

The box at the top of the studio lists what will change in the database. Deleting `note` drops its
table, so tick **Allow destructive steps** this once, then press **Apply**. From here on the app can
be used. Later changes to views, pages and menus alone need no Apply: they are live after **Save**.

## 7. Use it

Open **People** in the side menu and press **Add person**: Sam with the role Staff, Mia with the
role Manager. Without a mail server you get a link for each, once; open it in a private window to
choose a password and sign in as that person. More in [People](people.md).

Everything you did is in the files of `loans/`. `specdesk check loans` reads them, an agent or
an editor can go on from there, and git can keep their history.

Next: the [concepts](concepts.md) behind these files.
