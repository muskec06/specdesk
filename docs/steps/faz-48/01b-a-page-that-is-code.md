# Phase 48 / 01b — A page that is code

**Goal:** a screen that looks like no other is a page of the app like every other.

**Tasks**

- A page of `views/_app.yaml` may be one component over the whole width, without header or grid, also over the whole window for a wall screen; menu, roles, address and filters in the address as for any page.
- Its text form is required and stands in `render --text`; a view that breaks leaves the text form and the menu.
- `specdesk scaffold component --page`; its code loads with the page, not with the start.
- Libraries of the app's own (a map, a 3D view, a chart library) are bundled from its `package.json`; what the CSP allows and what not is written down.
- The view sees the theme: colors of series, light and dark, density, motion switched off; the tokens are listed for people and agents.
- `serve` bundles a changed view anew and the page shows it, without a restart.
- The studio lists such a page, shows its preview, and says which file to edit.

**Done when:** a page with a library of its own runs from the released image, in both themes and languages, and the start did not grow.

**Out of scope:** an editor for code in the studio.
