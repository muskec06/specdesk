# Phase 0 — archived handoff notes

### planning — done
- Has: CLAUDE.md, docs/ (PROJECT, DECISIONS, STATUS, steps/faz-0), LICENSE, NOTICE.md, CI skeleton
- Open: license (D-007) provisional until the user confirms

### 01-monorepo-iskelet — done (d52d1dd)
- Has: pnpm workspace (packages/spec, core, cli), tsconfig.base.json (strict, NodeNext, project references), vitest.config.ts, eslint.config.js, scripts/progress.py, CI on real commands
- Next step uses: packages build to dist/ with `tsc -b`; cross-package imports `@specdesk/<pkg>`; CLI `run(argv): {code, out}` (packages/cli/src/index.ts)
- Run: `pnpm check && pnpm test` ; `pnpm -s specdesk --version`
- Decision: `pnpm check` includes prettier --check; bin file carries SPDX on line 2 (shebang); eslint no-non-null-assertion off (noUncheckedIndexedAccess)

### 02-spec-semasi-v0 — done (75ff2ec)
- Has: packages/spec/src — schema.ts (Zod, FIELD_SCHEMAS), load.ts (`loadSpec`, `toCanonicalJson`), fs.ts (`loadSpecDir`), source.ts (YAML → line), issues.ts (zod → SDxxx), codes.ts (`CODES` catalog), model.ts (`SpecModel`)
- Next step uses: `loadSpecDir(dir): Promise<{model?, diagnostics}>`, `formatDiagnostic(d)`, `CODES[code].{title,hint}`; JSON output = `Diagnostic` objects
- Run: `pnpm test` ; goldens in packages/spec/fixtures/<case>/expected.txt, rewrite with `UPDATE_GOLDEN=1 pnpm test`
- Decision: D-012 (repo in English), D-013 (codes + one-pass reporting), D-014 (app.yaml + objects/<name>.yaml, shorthands)
- Open: YAML syntax errors in flow maps are reported one line late (yaml library position); decimal/money precision defaults left to Phase 1

## Phase 0 — Foundation

| Step | Status | Commit |
| --- | --- | --- |
| [01-monorepo-iskelet](steps/faz-0/01-monorepo-iskelet.md) | done | d52d1dd |
| [02-spec-semasi-v0](steps/faz-0/02-spec-semasi-v0.md) | done | 75ff2ec |
| [03-dogrulayici-cli](steps/faz-0/03-dogrulayici-cli.md) | done | fb7b0d9 |
| [04-ornek-uygulama-spec](steps/faz-0/04-ornek-uygulama-spec.md) | done | 4dadf77 |
| [05-faz-1-plani](steps/faz-0/05-faz-1-plani.md) | done | 69c570d |

### 03-dogrulayici-cli — done (fb7b0d9)
- Has: packages/cli/src/index.ts (`run(argv): Promise<{code, stdout, stderr}>`, check/explain/schema), packages/spec/src/summary.ts (`schemaSummary()`), `CODES[code].explain`
- Next step uses: `pnpm specdesk check examples/purchasing` (prints `ok <app>: N objects, M fields`); `pnpm -s specdesk schema` as the language reference
- Run: `pnpm test` ; `pnpm -s specdesk check packages/spec/fixtures/values`
- Decision: D-015 (CLI output contract, 20-diagnostic cap)
- Open: none

### 04-ornek-uygulama-spec — done (4dadf77)
- Has: examples/purchasing (app.yaml; objects supplier, item, purchase_request, purchase_order), spec additions `title_field` (SD041) and text `format`
- Next step uses: PROJECT.md §7 gap list (user object, currency, row permissions, table min rows) when planning Phase 1
- Run: `pnpm -s specdesk check examples/purchasing` (also in CI and in cli tests)
- Decision: D-016
- Open: computed expressions unchecked; see PROJECT.md §7

### 05-faz-1-plani — done (69c570d)
- Has: docs/steps/faz-1/01..08, decisions D-017..D-021, Phase 0 end report, Phase 0 history in docs/history/faz-0.md
- Next step uses: D-017 (`Db` interface, PGlite + pg adapters), D-018/D-019 (system columns, type mapping)
- Run: `python3 scripts/progress.py`
- Decision: D-017 own SQL helpers, D-018 snapshot diff migrations, D-019 type mapping, D-020 tenancy in data layer, D-021 user object in Phase 2
- Open: license (D-007) provisional; money uses one app-level currency
