# Phase 6 / 04 — Agent guide (llms.txt)

**Goal:** One small file teaches an agent the whole workflow; everything else is fetched on demand.

**Tasks**
- `docs/llms.txt` (and `specdesk guide`, MCP prompt `guide`): what specdesk is, the loop (scaffold → edit spec → check → apply → render → test), command and tool list, error code families with where to read more (`schema <topic>`).
- Budget: under 4 KB; a test fails when it grows past it or names a command/tool that does not exist.
- `specdesk explain <code>` prints the one-paragraph explanation and fix for any check/runtime code (codes collected from the source in a test so none is missing).

**Done when:** Budget and consistency tests; explain covers all codes; push.

**Out of scope:** Documentation website (Phase 9).
