# Phase 7 — history

Old handoff notes moved out of STATUS.md.

### 01-studio-api — done (c77c94b)
- Has: packages/server/src/studio.ts (studioRoutes, StudioBackend, StudioError, ST001–ST004); packages/cli/src/studio.ts (createStudioBackend, tagOf); serve --studio [--studio-role]
- Next step uses: GET /api/v1/_studio/files|file?path=|check, POST patch {path, ops, dry_run, base}, PUT file {path, yaml, dry_run, base} → {ok, written, tag, changes, diagnostics[{file,line,code,message,hint}]}
- Run: npx vitest run --project node packages/cli/src/studio.test.ts
- Decision: D-092 (backend injected into the server; content tags; role flag)
- Open: model reload after writes moved to 05; deleting files not in the studio API yet
