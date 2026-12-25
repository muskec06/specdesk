# Phase 25 / 05b — Sending: agents and the studio

**Goal:** An agent can prepare a message for somebody outside, a person sends it; `send` needs no YAML.

**Tasks**

- A proposal with `operation: send` (view, to, subject, text): the person who approves reads and sends it as themselves, with their rights and their daily limit; the MCP `data` tool can propose it within its size limit.
- The studio edits `send` of a print view and picks the print of a transition (`PLANNED` 25/05b in packages/ui/src/app/studio-coverage.test.ts is empty again).

**Done when:** a proposed message goes out after its approval in a test, and cannot go out without one.

**Out of scope:** agents that send on their own (D-176).
