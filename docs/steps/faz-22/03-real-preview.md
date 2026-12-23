# Phase 22 / 03 — The preview is the real screen

**Goal:** A builder sees the screen people will get, before saving.

**Tasks**

- The preview draws the page, form or list with the app's own components from the unsaved spec and sample data; the text form stays one click away.
- "View as" works in it; nothing in it writes or leaves the page.
- Too slow for each change: drawn after a pause, the last picture stays until then.
- Split into 03a (server: model and sample data of the unsaved spec) and 03b (screen) if needed.

**Done when:** a browser test changes a block and sees it drawn before Save; a click on a button in the preview changes no data.

**Out of scope:** editing inside the preview.
