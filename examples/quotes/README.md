# examples/quotes — records in three currencies

Quotes to customers in euros, dollars or pounds. The report, the board and the start page add them
up in euros at the rate of the day of each quote (docs/site/concepts.md, "Currencies"). A manager
keeps the rates; sample data brings two years of them.

```bash
pnpm specdesk check examples/quotes
pnpm specdesk serve examples/quotes --demo
pnpm specdesk render --text examples/quotes /quote/views/by_month
```
