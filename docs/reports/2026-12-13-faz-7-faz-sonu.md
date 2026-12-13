# specdesk progress report — 2026-12-13 — Phase 7 phase end

## Summary
Phase 7 is finished. The low-code studio in the browser edits the whole app: objects and fields, views, pages, the menu, permissions and workflows, plus a raw YAML source tab. It writes the same YAML files as agents. Each change is checked with a dry run and shows a preview with sample data. The person applies migrations from the browser, and the running app follows without a restart. The most important finding: patches must look hand-written. Untouched lines stay byte-identical, so studio edits, agent edits and hand edits mix in one file and in git.

## Completed steps (this period)
| Step | Commit | One sentence |
| --- | --- | --- |
| 09-studio-e2e | 3d76662 | Browser e2e of the full studio flow, an eval that extends a studio-made app via MCP, /studio in the smoke run |
| 10-faz-8-plani | (this push) | Phase 8 step files (11 steps), Phase 7 history, this report |

Phase 7 overall: 13 steps (01, 02, 03a/b, 04a/b, 05, 06, 07a/b, 08, 09, 10); interim reports ara, ara-2, ara-3.

## Metrics
| Metric | Value | Previous | Target |
| --- | --- | --- | --- |
| Tests / status | 515 + 11 e2e / green | 446 / green (Phase 6 end) | green |
| Untouched lines changed by a studio patch | 0 (6 goldens) | – | 0 |
| Studio preview (server render with sample data) | ~1.5–2.5 s | – | < 3 s |
| Studio e2e (create → apply → record → KPI) | ~10 s | – | < 30 s |
| Eval tasks with replays | 9/9 pass | 8/8 | all |
| `specdesk check examples/purchasing` | 0.92 s | 1.15 s (pnpm wrapper) | < 2 s |

## New decisions
- D-091 … D-094: opt-in studio, studio API with content tags and 409 conflicts, field editing from the file text, rename and move ops.
- D-095 … D-098: server-side preview, form/kanban editing, plan and apply with a reloading app host, permissions and workflows.
- D-099 … D-102: page blocks, menu editor, polling sync with keep/take choice, reload on save when nothing is pending.

## Risks and open questions
- A renamed field is not renamed in views (VW002 points at it) → rename across files later; the source tab is the manual fix.
- Hooks keep the startup model after an apply (ESM import cache) → restart for hook changes.
- PDF output (08) needs a dependency choice (headless Chromium or a JS library); it is a license and image-size decision, and the step records it.
- The OpenRouter eval baseline is still open → the user decides when to run it.

## Next
- faz-8/01 file storage, 02 attachment UI, 03 export, 04 import.
- Needed from the user: none now. Phase 8/08 may ask about the PDF approach if it needs a paid service.
