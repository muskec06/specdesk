# Phase 30 / 02a — Filters of a page

**Goal:** One choice at the top of a page (this quarter, one course, one status) holds for all its blocks.

**Tasks**

- `filters` of a page: a period, a choice, a link; each names the field it means per object (`on: { order: order_date, invoice: issued_on }`), a default is possible.
- All data blocks follow, sections and tabs too, together with their own `filter`; a tile with a period compares with the period before the chosen one. A block of an object without the field says that it does not follow.
- The choice stands in the address, so a page can be sent and saved with it; the links of blocks to their lists carry it.
- `check` finds an unknown field or object and a filter that no block follows; `render --text` prints the filters and takes them in the address.
- What a role may not read is not offered.

**Done when:** the sales page of examples/purchasing changes as a whole with a period and a supplier, in a browser and as text.

**Out of scope:** the studio (02b); filters over links.
