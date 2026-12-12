# Phase 3 / 04 — App shell, login and navigation

**Goal:** A signed-in user sees the app with navigation to every object they may read.

**Tasks**
- Router (D-041): `/login`, `/:object`, `/:object/new`, `/:object/:id`; URL keeps list query.
- Login screen (email, password, tenant choice) using `/_auth/login`; sign-out; session expiry → login.
- Shell: sidebar with objects the roles may read (spec order, labels by language), top bar with user, tenant, language and theme switch; responsive (drawer on mobile).
- Command palette (Ctrl/Cmd+K): go to object, create record.
- `specdesk serve` also serves the built UI at `/` (static files, SPA fallback).

**Done when:** jsdom tests for login, navigation by role and palette; push.

**Out of scope:** List and form content (05, 06).
