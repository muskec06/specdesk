# Phase 16 / 01b — Search box in lists

**Goal:** The list has a search box that people reach from the keyboard.

**Tasks**
- A search box above the list (`/` focuses it, Esc clears), debounced, kept in the URL and
  in saved filters; the filter chips show it.
- Fake source and text render: `search: <words>` in the list render; the fake source
  matches like the server.
- Link picker searches with `q=` too (title, code, record name), not only `like` on the title.

**Done when:** tests for the box, the URL, saved filters, the picker and the render pass.

**Out of scope:** search across objects (02).
