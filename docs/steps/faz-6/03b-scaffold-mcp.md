# Phase 6 / 03b — scaffold: hooks, workflows and MCP tools

**Goal:** The remaining scaffolds, also as MCP tools.

**Tasks**
- `scaffold hook <dir> <object> <event> <name>`: adds the hook name to the object spec and a typed stub export to hooks/<object>.ts.
- `scaffold workflow <dir> <object> --states a,b,c [--field status]`: select field (if missing), linear transitions a→b→c with all roles, `final` = last state.
- MCP tool `scaffold` (kind app-less: object, hook, workflow) returning the check text.

**Done when:** Golden tests; MCP test scaffolds an object with a workflow and a hook, applies it and runs a transition; push.

**Out of scope:** Templates from the network.
