# Phase 12 — history

Old handoff notes moved out of STATUS.md.

### faz-12/01-app-theme — done (c4d3e49)
- Has: spec/theme.ts (themeTokens, themeCss, themeSummary, accentProblem, passingStep, THEME_*), app.yaml `theme:`, TH001/TH002; ui app/theme.ts (applyTheme/useAppTheme), studio App → Theme (theme-editor.tsx, model/theme-editor.ts), logo in sidebar/login, public GET /_brand
- Next step uses: `--sd-*` tokens (radius/density/font now theme-driven); AppDef.theme; ThemePreview for previews
- Run: pnpm specdesk render --text examples/purchasing /
- Decision: D-146 (schema budget 2450, system fonts only)
- Open: examples now themed (purchasing teal/slate/large, inventory orange/stone/small/compact)
