# specdesk progress report — 2026-12-12 — Phase 2 phase end

## Summary
Phase 2 is done: any spec is now served as a REST API with login, sessions, scoped API keys,
role and own-row permissions, an audit log, a typed query language and a generated OpenAPI
document. The purchasing flow runs over HTTP, and a 100k-row filtered, sorted list answers in
~20 ms on PostgreSQL (target < 200 ms). Phase 3 (UI core) is planned in nine steps.

## Completed steps (this period)
| Step | Commit | One sentence |
| --- | --- | --- |
| 05-rest-server | b71b40b | Fastify server, Bearer/cookie auth, error bodies, `specdesk serve`. |
| 06-openapi | d27dcd9 | OpenAPI 3.1 from the spec, golden, `specdesk openapi`. |
| 07-auth-endpoints | ca86f23 | Login/logout/me, API keys with role subsets, login limit, `specdesk admin`. |
| 08-api-e2e | b14d22a | HTTP scenario, 100k perf, nightly PostgreSQL job. |
| 09-faz-3-plani | (this push) | Phase 3 step files and UI decisions. |

## Metrics
| Metric | Value | Previous | Target |
| --- | --- | --- | --- |
| Tests / status | 179 / green | 157 / green | green |
| API list, 100k orders, filter + sort | 20 ms PostgreSQL, 28–40 ms PGlite | – | < 200 ms |
| Nightly PostgreSQL job | green (manual dispatch) | – | green |
| Agent eval: tokens per task / success rate | – (Phase 6) | – | – |

## New decisions
- D-037: HTTP status by code family, PATCH version/ETag, serve refuses unmigrated databases.
- D-038: OpenAPI shape (Input/Patch schemas, x-link, decimals as strings).
- D-039: auth endpoints, cookie flags, login limit, key role subsets.
- D-040: nightly PostgreSQL job; index sort/filter fields in the example.
- D-041..D-044: UI stack, view models, default views, text render format.

## Risks and open questions
- Status changes need workflows (Phase 5); until then approval is not possible over HTTP.
- Login limiter is per process → shared store when running several servers (Phase 9).
- OpenAPI is large for agents (~45 KB minified for 4 objects) → compact form with MCP (Phase 6).
- License still provisional (D-007) → user decides.

## Next
- Phase 3: 01 UI package and tokens, 02 view model, 03 `render --text`, 04 app shell.
- Needed from the user: nothing blocking.
