# Phase 20 / 01 — Order of options and leftovers

**Goal:** What both app builds of Phase 19 stumbled over is closed.

**Tasks**
- A select sorts by the order of its options, not by their text (lists, boards, reports, exports,
  `data`); measure the 100k list before and after, with an index if it needs one.
- `list` blocks take `sort`.
- Small texts: "1 cards" and other counts of one.
- The eval harness scores an app twice without its own records getting in the way.

**Done when:** a test per point; the helpdesk example needs no rank field; the nightly bench stays
under its limits.

**Out of scope:** new field types (04).
