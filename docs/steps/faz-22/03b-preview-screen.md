# Phase 22 / 03b — The preview is the real screen

**Goal:** A builder sees the screen people will get, before saving.

**Tasks**

- The preview draws the page, form or list with the app's own components: `createHttpSource({ baseUrl: '/api/v1/_studio/sandbox/<id>' })`. An address of its own (`/_preview`) in a frame keeps its dialogs, widths and keys apart; the UI's policy then allows framing by the same origin for that address only.
- The text form stays one click away; "View as" works in both.
- Nothing in it writes or leaves the page: a refused write says so in plain words, links to other addresses do not open.
- Drawn after a pause; the last picture stays until then. An id that is gone (`ST006`) is started again.
- Component views of the app are drawn as usual.

**Done when:** a browser test changes a block and sees it drawn before Save; a click on a button in the preview changes no data.

**Out of scope:** editing inside the preview.
