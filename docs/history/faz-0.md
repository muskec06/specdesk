# Phase 0 — archived handoff notes

### planning — done
- Has: CLAUDE.md, docs/ (PROJECT, DECISIONS, STATUS, steps/faz-0), LICENSE, NOTICE.md, CI skeleton
- Open: license (D-007) provisional until the user confirms

### 01-monorepo-iskelet — done (d52d1dd)
- Has: pnpm workspace (packages/spec, core, cli), tsconfig.base.json (strict, NodeNext, project references), vitest.config.ts, eslint.config.js, scripts/progress.py, CI on real commands
- Next step uses: packages build to dist/ with `tsc -b`; cross-package imports `@specdesk/<pkg>`; CLI `run(argv): {code, out}` (packages/cli/src/index.ts)
- Run: `pnpm check && pnpm test` ; `pnpm -s specdesk --version`
- Decision: `pnpm check` includes prettier --check; bin file carries SPDX on line 2 (shebang); eslint no-non-null-assertion off (noUncheckedIndexedAccess)
