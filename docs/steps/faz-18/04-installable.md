# Phase 18 / 04 — Installable app

**Goal:** The app can be installed on a phone or desktop and opens when the network is slow.

**Tasks**
- Web manifest from the spec (name, theme color, logo as icon), served per app; page metadata.
- A service worker that caches the app's own files only (versioned, old caches removed); it must
  work with the CSP and with rolling upgrades of several server processes.
- A quiet "new version, reload" notice; an offline page instead of a browser error. TR + EN.

**Done when:** a browser test installs the worker, goes offline and gets the shell; upgrade tested.

**Out of scope:** cached records (05); push notifications (they use the browser vendors' servers).
