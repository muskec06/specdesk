# Design checklist

Every default screen (login, home, list, form, board, calendar, report, dashboard, custom
page) is checked against this list in light and dark mode, at 1280 px and 390 px. Items
marked (auto) are checked each night by `scripts/ui-visual.mjs`; the others are reviewed
from its screenshots (visual-out/, the `ui-visual` artifact) when a screen changes.

## Checklist

1. Spacing: only the token scale (Tailwind steps, `px-pad`, `h-row`); no one-off pixels.
2. Type: `text-xs` (meta, table heads), `text-sm` (body, controls), `text-base`/`text-lg`
   (section titles), `text-xl` (page title); one page title (h1) per screen.
3. Alignment: numbers right-aligned with `tabular-nums`; labels above fields; actions on
   the right of the page header.
4. States: loading (skeleton with `aria-busy`), empty (EmptyState with the next action) and
   error (ErrorState with retry) exist for every data view.
5. Focus: every control shows the `:focus-visible` ring; no focus trap outside dialogs.
6. Contrast: text and controls pass WCAG AA in both modes, including accent text on its
   soft tint (auto: axe, zero issues of any impact; theme tokens step colors until they pass).
7. Phone: no screen scrolls sideways; wide tables, tab rows and boards scroll in their own
   box; cells do not wrap mid-value (auto: scroll width check). Every control has a touch area
   of 44 px and none is covered (auto: `scripts/ui-phone.mjs`, all three examples; its
   screenshots are in phone-out/, the `ui-phone` artifact). Lists are cards, the main form
   actions stay at the bottom.
8. Names: visible text is part of each control's accessible name; tables have headers
   (auto: axe).
9. Motion: overlays, panels and notices enter in at most 180 ms and not at all with
   `prefers-reduced-motion`; closing is instant.
10. Dark mode: the same hues, lightened for dark surfaces, never an inversion.

## Result (faz-12/05b)

| Screen    | 1-5, 9-10 (review) | 6-8 (auto) | Fixed in 05a/05b                                     |
| --------- | ------------------ | ---------- | ---------------------------------------------------- |
| login     | pass               | pass       | —                                                    |
| home      | pass               | pass       | nav item contrast; phone top bar; list block table   |
| list      | pass               | pass       | phone overflow, wrapped cells, tab row, keys hint    |
| form      | pass               | pass       | phone overflow in child table; actions column header |
| board     | pass               | pass       | —                                                    |
| calendar  | pass               | pass       | cell labels hid their events                         |
| report    | pass               | pass       | wrapped group names (chart text size: 05c)           |
| dashboard | pass               | pass       | band subtitle contrast; compare table header         |
| page      | pass               | pass       | —                                                    |

Open: the example's logo has dark text that does not read on the dark sidebar (an app
asset, not the UI); charts are reviewed in 05c.
