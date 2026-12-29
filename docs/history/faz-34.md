# faz-34: handoff notes

### faz-34/01 — done (253018e)

- What exists: DECISIONS.md is a digest by topic (10 KB), all decisions in full in docs/history/decisions-archive.md; view editor as a part of its own (`ViewEditor.ahead()` when the studio opens), `model/page-names.ts`; `ui-access` and `ui-second-step` in the `ui-smoke` job of the night
- For the next step: new decisions go into the table at the end of DECISIONS.md; room now: studio 81.9 of 90 KB (budget lowered from 100), views text 5027 of 5195, start 232.8 of 240
- Run: `node scripts/bundle-size.mjs`
- Decision: D-335
- Measured: longest browser scripts offline 97 s, second-step 86 s, access 82 s, visual 71 s, studio-fit 70 s. Looked at twice: axe on six screens in `ui-visual` and `ui-access`, with other records; left, as it is about 12 s
- Room is still short in the text of `hooks` (18 characters), `workflow` (16) and the general one (11)
