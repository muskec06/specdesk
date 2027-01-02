# Packages

A package is a reusable part of an app: objects, their views and hooks. An app includes
packages in `app.yaml` and can extend what they define. Packages are plain folders, so
people and agents read and change them like any other spec file.

## Layout

```text
contacts/
  specdesk.yaml        # the manifest
  objects/contact.yaml
  views/contact.yaml
  hooks/contact.ts     # hooks of the package's objects
  assets/
```

```yaml
# specdesk.yaml
package: contacts
version: 1.2.0
description: People and companies to keep in touch with.
provides:
  objects: [contact]
  views: [contact]
```

`provides` must list every `objects/` and `views/` file (PK004), so a reader can trust it.
A package cannot hold `app.yaml`, the menu and pages (`views/_app.yaml`) or scheduled jobs
(`hooks/_jobs.ts`) or routes (`hooks/_routes.ts`): those belong to the app (PK005).

Images in `assets/` (png, jpg, svg, webp) are served at `/_pkg-assets/<package>/<file>`,
e.g. `/_pkg-assets/contacts/contact.svg`; the app's own `assets/` stay at `/_app-assets/`.

In the studio a package object shows its package and version. Without an extend file it is
read-only; with `objects/<name>.yaml` holding `extend: <name>`, the studio edits that file:
the fields it adds and the permissions, with the package's fields listed read-only.

## Using a package

```yaml
# app.yaml
app: deals
roles: [sales, viewer]
use: [contacts@^1.2]
```

Each entry is `<name>@<range>` or a relative path such as `../shared/contacts`. A name is
looked up in `<app>/packages/<name>/`, then in `node_modules/<name>/` of the app folder
and its parents, then in the folders of `SPECDESK_PACKAGES` (a path list) and last in the
standard packages that ship with specdesk. Ranges: `1.2.3`, `1`, `1.x`, `^1.2.0`, `~1.2.0`, `>=1.2.0`, `*`.
A missing package is PK001, a version outside the range PK002.

The package's files are checked with the app's; every message names the file it is
about, inside the package or the app. An object or view defined both in a package and in
the app is an error that names both files.

## Extending a package object

A file with `extend:` instead of `object:` adds fields to an object defined elsewhere and
may replace its permissions. Packages usually leave permissions to the app, since roles
are the app's:

```yaml
# objects/contact.yaml in the app
extend: contact
fields:
  segment: { type: select, options: [small, large] }
permissions:
  sales: all
  viewer: [read]
```

A field the object already has cannot be redefined (PK007). The app can also add views
for a package object in its own `views/<object>.yaml`; view names must not repeat the
package's.

Hooks of a package object come from the package's `hooks/<object>.ts` and
`hooks/_shared.ts`.

## Standard packages

specdesk ships reusable packages in `packages-apps/` of the repository; the Docker image
has them in `/opt/specdesk/packages-apps` and finds them by name.

| Package | Objects | What it is for |
| --- | --- | --- |
| `contacts` | `contact` | people to keep in touch with: name, job title, email (stored in lower case), phone |

The purchasing example uses `contacts@^1` and ties contacts to suppliers:
`examples/purchasing/objects/contact.yaml` adds a `supplier` link and the permissions, and
the supplier form lists its contacts.
