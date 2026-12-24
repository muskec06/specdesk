# Phase 24 / 04 — Drafts without a network

**Goal:** Someone in a cellar or a field writes a new record, and it is there when they are back online.

**Tasks**

- In offline apps (D-206) a new record can be written and is kept on the device as a draft of its owner; it is sent when the server answers, or by hand.
- What the server refuses stays a draft with its message; nothing is lost and nothing is sent twice.
- Drafts are listed and can be thrown away; signing out warns before it clears them.
- Only new records: changing existing ones offline needs conflict rules and stays out.

**Done when:** a browser test writes offline, loses the page, comes back online and finds one record; a refused draft is put right and sent.

**Out of scope:** changing or deleting records offline; files in drafts.
