# Phase 9 / 06a — App packages (plugins): format and loading

**Goal:** Reusable parts of apps (objects, views, hooks) ship as packages an app can include.

**Tasks**
- Package format: a folder or npm package with `specdesk.yaml` (name, version, provides) and the usual `objects/`, `views/`, `hooks/`, `assets/`.
- app.yaml `use: [<package>@<range>]`; the loader merges package files under the app (name clashes are errors with both locations); the app can extend a package object with extra fields and views.
- check/render/serve work with packages; diagnostics name the package file.

**Done when:** a test app using a local package checks, migrates and renders; push.

**Out of scope:** A registry or marketplace, paid packages.
