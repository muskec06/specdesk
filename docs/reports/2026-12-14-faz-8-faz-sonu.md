# specdesk progress report — 2026-12-14 — Phase 8 phase end

## Summary
Phase 8 is finished. Apps now hold files (attachment fields with limits, previews and thumbnails), move data in and out (CSV/JSON export, CSV import with a dry run and column mapping), report (grouped report views with subtotals, charts, drill down, CSV, edited in the studio), print (print formats, a clean print page, PDF from the CLI, the API and hooks) and speak several languages (declared app languages, IN001 translation warnings, CSV translation round trip, the user's language saved on the server). The most important finding: one view model per feature (report, print) feeds the text render, the browser and the PDF, so agents test with text what people see on screen and paper.

## Completed steps (this period)
| Step | Commit | One sentence |
| --- | --- | --- |
| 09a-spec-i18n | 0131a7f | app languages, IN001 warnings, `specdesk i18n export/import` |
| 09b-ui-i18n | 5e1fc3b | language saved on the user, app languages in the switch, studio markers |
| 10-phase-8-e2e | 40a127e | CSV import in the nightly smoke, eval tasks add-report and import-rows |
| 11-faz-9-plani | c4738a9 | Phase 9 step files (11 steps), Phase 8 history, this report |

Phase 8 overall: 16 steps (01, 02, 03, 04a/b, 05, 06a/b, 07a/b, 08a/b, 09a/b, 10, 11); interim reports ara, ara-2, ara-3.

## Metrics
| Metric | Value | Previous | Target |
| --- | --- | --- | --- |
| Tests / status | 600 + 11 e2e / green | 515 + 11 e2e (Phase 7 end) | green |
| Eval tasks with replays | 11/11 pass | 9/9 | all |
| Nightly ui-smoke steps | 14 (upload, import, report, print + PDF) | 10 | all green |
| PDF of a sample order | 1 page, ~24 KB, no browser | – | small |
| Agent guide (llms.txt) | 3.9 KB | 3.2 KB | < 4 KB |

## New decisions
- D-103 … D-106: raw-body uploads, immediate file saves, streamed export, all-or-nothing import.
- D-107 … D-110: import dialog, report view spec, report screen, studio report editor.
- D-111 … D-114: print views, print page, pdfkit + DejaVu PDF, injected PDF renderer and attachPdf.
- D-115 … D-117: app languages and IN001 warnings, user language on the server, phase 8 e2e.

## Risks and open questions
- llms.txt is near its 4 KB budget → Phase 9/04b moves detail into generated reference pages and `llms-full.txt`.
- XLSX export/import and custom fonts for PDF are not done → add on demand.
- Phase 9 needs outside services (image registry, npm, docs and demo hosting) and the license confirmation (D-007) → asked in 9/09, nothing is published before.

## Next
- faz-9/01 Docker image, 02 production settings, 03 backup and upgrades, 04 docs site.
- Needed from the user: none now; 9/09 lists the hosting, publishing and license questions.
