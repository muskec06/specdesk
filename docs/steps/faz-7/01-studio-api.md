# Phase 7 / 01 — Studio API

**Goal:** The server can read and write the app's spec files for the studio, with the same safety as the MCP write tools.

**Tasks**
- `specdesk serve <dir> --studio` turns on `/api/_studio/*` (off by default; admin role only; 404 otherwise).
- Endpoints: `GET files` (spec file list + version tag per file), `GET file?path=` (text + tag), `POST patch` (`{path, ops, dry_run, base}` → same ops and output as MCP `spec_patch`), `PUT file` (`{path, yaml, dry_run, base}`), `GET check` (diagnostics as `{file, line, code, message, hint}`).
- Reuse `patchYaml`, `appFile` and `checkDir` from packages/cli (move shared parts to a small module if needed); no second YAML writer.
- Conflict guard: `base` is the file tag the editor read; a stale tag answers 409 with the current tag (an agent or person changed the file).
- After a successful write the running server reloads the model (hooks with the `fresh` loader); DB changes are not applied here (see 05).

**Done when:** API tests (Fastify inject): read, patch, dry run, conflict, non-admin refused, path escape refused; push.

**Out of scope:** UI (02+), applying migrations.
