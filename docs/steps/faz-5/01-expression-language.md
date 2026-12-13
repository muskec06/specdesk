# Phase 5 / 01 — Expression language

**Goal:** One small, safe expression language (D-063) for computed fields, conditions and defaults, checked by `specdesk check`.

**Tasks**
- packages/spec `expr/`: tokenizer, parser to an AST, checker (field refs, child-table context, types), evaluator; browser-safe, no `eval`.
- Syntax: numbers, strings, `true/false/null`, field names, `table.field` inside aggregates, `+ - * /`, comparisons, `and/or/not`, parentheses; functions `sum min max avg count` (over a child table), `round(x, n)`, `coalesce(a, b, …)`, `if(c, a, b)`, `today()`, `now()`.
- Decimal math without floats: scaled BigInt for decimal/money (precision from the target field); divide by zero → null.
- Check codes EX001… (`file:line code message` + hint): syntax error with column, unknown field, aggregate outside a table, type mismatch, computed cycle.
- `specdesk schema` summary names the language in one line (stay under 2200 bytes).

**Done when:** Parser/checker/evaluator unit tests incl. every EX code; purchasing `computed` expressions pass check; push.

**Out of scope:** Storing computed values (02), hooks (03).
