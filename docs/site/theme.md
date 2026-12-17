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
  font: system # system (default), inter, serif, mono
  logo: assets/logo.svg # sidebar and login page
```

Every key is optional. An app without `theme:` looks as before.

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
steps. Users still switch between light and dark in the header.

## Neutral, radius, density, font

- **neutral** sets the background, surface, border and text grays. `slate` is cool,
  `stone` is warm and `zinc` sits between them.
- **radius** sets the corners of cards, fields and buttons, from square (`none`) to round
  (`large`).
- **density: compact** gives shorter rows and smaller padding, for tables with many rows.
- **font** uses fonts the device already has, since no font files ship with the app.
  `inter` uses Inter when it is installed and the system font otherwise.

## Logo

`logo` points to an image in the app's `assets/` folder (png, jpg, svg or webp). It
appears next to the app name in the sidebar and on the login page. The login page reads
the name and theme from the public `GET /api/v1/_brand`, which returns nothing else from
the spec.

## Studio and text form

In the studio, **App → Theme** has a field for each key and a live preview in light and
dark mode. Check messages appear under the fields before you save.

`specdesk render --text <app> /` prints the theme on one line under the app name:

```text
[app purchasing]
theme: accent teal #0c7a8a, neutral slate, radius large, density comfortable, font system, logo assets/logo.svg
```

Per-tenant themes, custom CSS and uploaded font files are not supported.
