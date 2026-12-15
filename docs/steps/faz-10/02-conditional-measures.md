# Phase 10 / 02 — Conditional and signed measures

**Goal:** A measure can count or sum only where a condition holds, or with a sign by condition (receipt +, issue −).

**Tasks**
- Spec: `sum:quantity where kind=receipt` and a signed form; checks and codes.
- SQL generation (FILTER / CASE), UI and text render.
- A report can take a row once per side of a transfer (from: −, to: +), or the gap is stated.

**Done when:** examples/inventory shows a true stock balance per item and warehouse; push.

**Out of scope:** Valuation, costing.
