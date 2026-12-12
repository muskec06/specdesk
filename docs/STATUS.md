# Status

Each session runs the first "pending" or "partial" step in the table below.
Rules: CLAUDE.md → "Oturum düzeni".

**Next step:** faz-0/03-dogrulayici-cli
**Report counter:** 2/4 completed steps (interim report at 4; phase report at phase end)
**Last report:** none
**Completed phases:** none

## Phases

| Phase | Name | Status |
| --- | --- | --- |
| 0 | Foundation (toolchain, spec v0, validator) | active |
| 1 | Data layer (spec → schema, CRUD) | pending |
| 2 | API and authorization | pending |
| 3 | UI core (shell, list, form) | pending |
| 4 | View language (kanban, master-detail, dashboard, custom page) | pending |
| 5 | Business logic (hooks, workflow, computed fields) | pending |
| 6 | Agent tooling (MCP, scaffold, eval) | pending |
| 7 | Low-code studio | pending |
| 8 | Reports, print, files, i18n | pending |
| 9 | Productization (Docker, docs, demo) | pending |

## Phase 0 — Foundation

| Step | Status | Commit |
| --- | --- | --- |
| [01-monorepo-iskelet](steps/faz-0/01-monorepo-iskelet.md) | done | d52d1dd |
| [02-spec-semasi-v0](steps/faz-0/02-spec-semasi-v0.md) | done | 75ff2ec |
| [03-dogrulayici-cli](steps/faz-0/03-dogrulayici-cli.md) | pending | |
| [04-ornek-uygulama-spec](steps/faz-0/04-ornek-uygulama-spec.md) | pending | |
| [05-faz-1-plani](steps/faz-0/05-faz-1-plani.md) | pending | |

## Latest handoff notes

### 02-spec-semasi-v0 — done (75ff2ec)
- Has: packages/spec/src — schema.ts (Zod, FIELD_SCHEMAS), load.ts (`loadSpec`, `toCanonicalJson`), fs.ts (`loadSpecDir`), source.ts (YAML → line), issues.ts (zod → SDxxx), codes.ts (`CODES` catalog), model.ts (`SpecModel`)
- Next step uses: `loadSpecDir(dir): Promise<{model?, diagnostics}>`, `formatDiagnostic(d)`, `CODES[code].{title,hint}`; JSON output = `Diagnostic` objects
- Run: `pnpm test` ; goldens in packages/spec/fixtures/<case>/expected.txt, rewrite with `UPDATE_GOLDEN=1 pnpm test`
- Decision: D-012 (repo in English), D-013 (codes + one-pass reporting), D-014 (app.yaml + objects/<name>.yaml, shorthands)
- Open: YAML syntax errors in flow maps are reported one line late (yaml library position); decimal/money precision defaults left to Phase 1

### 01-monorepo-iskelet — done (d52d1dd)
- Has: pnpm workspace (packages/spec, core, cli), tsconfig.base.json (strict, NodeNext, project references), vitest.config.ts, eslint.config.js, scripts/progress.py, CI on real commands
- Next step uses: packages build to dist/ with `tsc -b`; cross-package imports `@specdesk/<pkg>`; CLI `run(argv): {code, out}` (packages/cli/src/index.ts)
- Run: `pnpm check && pnpm test` ; `pnpm -s specdesk --version`
- Decision: `pnpm check` includes prettier --check; bin file carries SPDX on line 2 (shebang); eslint no-non-null-assertion off (noUncheckedIndexedAccess)

### planning — done
- Has: CLAUDE.md, docs/ (PROJECT, DECISIONS, STATUS, steps/faz-0), LICENSE, NOTICE.md, CI skeleton
- Open: license (D-007) provisional until the user confirms

## Tried and dropped
- (none)
