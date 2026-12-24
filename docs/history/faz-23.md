# faz-23: handoff notes

### faz-23/01 — done (1901db5)

- Has: later screens through `lazyPage` (screens.tsx, app.tsx, list.tsx), i18n-studio.ts (texts and `t` of the studio), new measures in scripts/bundle-size.mjs; `daySpans`/`meetsSpans` in spec filter.ts and the condition `days` in core; `loopsOf` in records.ts + `loops` of a tree's top; hold and edge scroll in app/gantt.tsx
- Next step uses: 19 KB of room at the start, 14 KB for the studio; a new screen goes through `lazyPage`; a text used only by the studio goes to i18n-studio.ts
- Run: `node scripts/bundle-size.mjs`, `node scripts/ui-gantt.mjs`, `npx vitest run packages/cli/src/timezone.test.ts packages/core/src/data/tree.test.ts`
- Decision: D-246 (a day on a datetime is the whole day), D-247 (size budget; `@specdesk/ui` gives only types of later screens)
- Open: a tree with loops reads all its links for each level until they are repaired; real phone, captcha, penetration test, release answers → user
