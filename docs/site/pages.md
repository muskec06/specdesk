# Pages and layout

Dashboards and pages are defined in `views/_app.yaml` under `pages:` and open at
`/p/<name>`. A page has a header and blocks laid out on a grid.

```yaml
pages:
  overview:
    type: dashboard
    label: { en: Overview, tr: Genel bakış }
    columns: 3 # 1..4 on wide screens (default 4)
    header:
      subtitle: Orders, requests and suppliers at a glance
      band: true # accent-colored band; or cover: assets/cover.jpg
      actions:
        - { label: New order, to: /purchase_order/new } # /new is a primary button
        - { label: Order schedule, to: /purchase_order/views/schedule }
    blocks:
      - kpi: { object: purchase_order, measure: count, label: Orders }
      - section:
          label: Trends
          description: Purchase orders by status and by month
          blocks:
            - chart: { object: purchase_order, chart: line, group: order_date, by: month, span: 2 }
            - chart: { object: purchase_order, chart: donut, group: status, span: 1 }
      - tabs:
          - label: Open orders
            blocks: [{ list: { object: purchase_order, filter: "status[ne]=cancelled", span: 3 } }]
          - label: Suppliers
            blocks: [{ list: { object: supplier, span: 3 } }]
```

## Grid

- `columns` sets the number of columns on wide screens. Tablets use 2 columns and phones
  stack every block in one column.
- `span` on a kpi, chart or list block is how many columns it takes. The default is 1 for
  a kpi and 2 for the others, capped at the column count. `span_md` (1 or 2) sets the
  tablet width; it defaults to `span`, capped at 2.
- Blocks flow left to right and wrap when the next one does not fit.
- Text and link blocks always take the full width.
- `card: false` drops the frame around a kpi, chart or list block.

## Data blocks

Besides `text`, `kpi`, `chart`, `list` and `links`, a page can use three more blocks:

```yaml
- timeline: { object: purchase_order, date: order_date, fields: [supplier, status], limit: 8 }
- progress: { object: purchase_order, measure: count, filter: "status[ne]=draft", goal: count, goal_filter: "status[ne]=cancelled" }
- compare: { object: purchase_order, date: order_date, period: month, group: status }
```

- **timeline** lists records by a date field, newest first, under one heading per day.
  `fields` (up to 3) are shown after each record's title.
- **progress** shows a measure against a goal and the percentage reached. The goal is a
  number (`goal: 2000000`) or another measure of the same object (`goal: count`, filtered by
  `goal_filter`). The bar turns green at 100%, uses the accent color from 50% and the
  warning color below that.
- **compare** puts this period next to the previous one (`period`, default `month`), with
  the change in percent and an arrow. With `group` (a select, link or bool field) there is
  one row per group.

## Sections and tabs

- `section` groups blocks under a title and an optional description. It can set its own
  `columns`. `collapsible: true` lets users fold it, and `collapsed: true` starts it
  folded. `card: true` frames the whole section.
- `tabs` shows one tab's blocks at a time. Every tab's data is loaded with the page, so
  switching tabs is instant.
- Sections and tabs sit at the top level of `blocks:`. They do not nest inside each other.

## Checks

| Code  | Problem                                                       |
| ----- | ------------------------------------------------------------- |
| VW012 | `span` is wider than the columns of the page or section       |
| VW013 | a section, a tabs block or a tab has no blocks                |
| VW014 | a section or tabs block sits inside another section or tab    |
| SD010 | an unknown key, e.g. `grid:` instead of `columns:`            |

## Studio

The studio page editor (**Pages → <page>**) edits the layout too:

- **Page layout** sets the columns, subtitle, band, cover and header actions. Actions are
  written as `label | /route` lines.
- Each kpi, chart and list card has `span`, `span_md` and `card`.
- A section card shows its settings and the blocks inside it, with its own **Add block**.
- A tabs card lists its tabs. Each tab can be renamed, moved, removed and given blocks, and
  **Add tab** appends a new one.
- Check messages appear on the card they concern, and the preview shows the page's text
  form.

## Text form

`specdesk render --text <app> /p/<page>` prints the header, then one `row:` line per grid
row with each cell's `[span]`, followed by the blocks' content. Sections appear between
`== … ==` lines, and every tab gets its own `=== tab: … ===` heading:

```text
grid: 3 columns
row: [1] Orders this month · [1] Order value · [1] Requests to approve
row: [3] section Trends
== Trends (3 columns) ==
row: [2] Orders per month · [1] Orders by status
row: [3] tabs
tabs: Waiting for approval | Open orders | Suppliers
=== tab: Waiting for approval ===
```
