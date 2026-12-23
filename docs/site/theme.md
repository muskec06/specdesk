# Theme

An app's colors, corners, density, font and logo are set in `app.yaml`. The UI turns
them into its design tokens. No CSS file is edited, and the studio and agents change the
theme like any other key.

```yaml
theme:
  accent: teal # a preset or #rrggbb
  neutral: slate # gray (default), slate, stone, zinc
  radius: large # none, small, medium (default), large
  density: compact # comfortable (default), compact
  sidebar: dark # dark (default), light
  font: system # system (default), inter, serif, mono
  logo: assets/logo.svg # sidebar and login page
  logo_dark: assets/logo-dark.svg # the same in dark mode
  icon: assets/icon.png # installed app and browser tab
```

Every key is optional. An app without `theme:` uses the defaults, with `blue` as its accent.

## Accent

The accent fills buttons and colors links and the selected menu item. The presets are
`blue` (default), `indigo`, `violet`, `teal`, `green`, `orange`, `red` and `pink`, and each
one passes the contrast check. A hex color works too.

`specdesk check` requires WCAG AA contrast (4.5:1). The accent is measured as link text on
the page background and under white button text. A color that is too light fails, and the
hint gives the closest darker color with the same hue:

```text
app.yaml:9 TH002 accent #f2c94c has contrast 1.48:1 against #f7f7f8 (needs 4.5)
  hint: use '#926b00' (same hue, passes AA)
```

A value that is neither a preset nor a hex color is `TH001`. The hint suggests the closest
preset, as in `did you mean 'teal'?`.

## Dark mode

Dark mode does not invert the light colors. It keeps the accent's hue and raises its
lightness until it reads on the dark surfaces. The chosen neutral also has its own dark
steps. Users still switch between light and dark at the foot of the menu.

## Neutral, radius, density, font

- **neutral** sets the background, surface, border and text grays. `slate` is cool,
  `stone` is warm and `zinc` sits between them.
- **radius** sets the corners of cards, fields and buttons, from square (`none`) to round
  (`large`).
- **density: compact** gives shorter rows and smaller padding, for tables with many rows.
- **sidebar** is a deep shade of the accent in both modes, checked for contrast. `light` gives it
  the color of the cards instead.
- **font** uses fonts the device already has, since no font files ship with the app.
  `inter` uses Inter when it is installed and the system font otherwise.

## Logo

`logo` points to an image in the app's `assets/` folder (png, jpg, svg or webp). It
appears next to the app name in the sidebar and on the login page when there is no `icon`; the
square icon stands better beside a name. With neither, the first letter of the name shows. A dark
sidebar takes `logo_dark`, or puts the logo on a light plate. The login page reads
the name and theme from the public `GET /api/v1/_brand`, which returns nothing else from
the spec.

A logo with dark text disappears on a dark page. `logo_dark` names the version for dark mode;
without it the logo gets a light plate there.

## App icon

`icon` is a square image for the browser tab and for the app installed on a phone or a desktop
(see [Deploying](deploy.md#installing-the-app)). Use a PNG of 512 × 512 px: iPhones do not take
an SVG here. Without `icon` the app gets its first letter on the accent color.

## Icons and colors of values

`icon:` on an object or a page picks its menu icon from a fixed set. A wrong name is an error
that lists the names. Objects without one get a plain icon.

```yaml
object: ticket
icon: ticket
fields:
  priority:
    type: select
    options:
      - low
      - { value: vip, label: VIP, tone: warning }
      - urgent
```

Badges, board cards, calendar entries and donut charts color a select value by what it means:

1. `tone:` on the option: `neutral`, `accent`, `success`, `warning` or `danger`.
2. Common words in the value: `urgent` is danger, `pending` is warning, `approved` is success.
3. For workflow states without a known word, the place in the workflow: first, on the way, end.

Options that are only categories (`web`, `phone`, `email`) stay without a color.

## Sample data that reads like yours

`specdesk serve --demo` and `data seed` invent records. `sample:` on a text or number field
gives the values to use, in turn:

```yaml
subject: { type: text, sample: [Printer prints blank pages, Invoice shows the wrong address] }
```

## Studio and text form

In the studio, **App → Theme** has a field for each key and a live preview in light and
dark mode. Check messages appear under the fields before you save.

`specdesk render --text <app> /` prints the theme on one line under the app name:

```text
[app purchasing]
theme: accent teal #007685, neutral slate, radius large, density comfortable, font system, logo assets/logo.svg
```

Per-tenant themes, custom CSS and uploaded font files are not supported.
