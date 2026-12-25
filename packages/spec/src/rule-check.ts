// SPDX-License-Identifier: AGPL-3.0-or-later
/** Checks of `checks` in an object file (faz-29/01). */
import { checkExpr, ExprError, exprRefs, parseExpr, type Expr, type ExprScope } from './expr.js';
import type { ParsedObject } from './load.js';
import type { PathSeg } from './source.js';
import { didYouMean } from './util.js';

/** SD056, and the EX codes of the formula. */
export function checkChecks(o: ParsedObject, scope: ExprScope): void {
  const fields = new Map(o.fields.map((f) => [f.name, f.def]));
  for (const [name, c] of Object.entries(o.def.checks ?? {})) {
    const path = ['checks', name];
    const bad = (at: PathSeg[], message: string, hint?: string) =>
      o.src.diag('SD056', at, message, { hint });
    let expr: Expr;
    try {
      expr = parseExpr(c.must);
      const got = checkExpr(expr, scope);
      if (got !== 'bool')
        throw new ExprError(
          'EX004',
          1,
          `gives ${got}, but a rule needs yes or no`,
          'compare: a <= b',
        );
    } catch (err) {
      if (!(err instanceof ExprError)) throw err;
      o.src.diag(err.code, [...path, 'must'], `${err.message} (col ${err.col})`, {
        hint: err.hint,
      });
      continue;
    }
    const reads = [...new Set(exprRefs(expr).map((r) => r.split('.')[0]!))];
    const own = reads.filter((r) => fields.has(r));
    if (!own.length) {
      bad([...path, 'must'], `'${c.must}' reads no field: it is the same for every record`);
      continue;
    }
    const never = impossible(expr, (field) => {
      const def = fields.get(field) as { options?: (string | { value: string })[] } | undefined;
      return def?.options?.map((x) => (typeof x === 'string' ? x : x.value));
    });
    if (never) bad([...path, 'must'], `it can never hold: ${never}`);
    const at = c.field ?? own[0]!;
    const f = fields.get(at);
    const where = c.field === undefined ? [...path, 'must'] : [...path, 'field'];
    if (!f) bad(where, `'${at}' is not a field of ${o.def.object}`, didYouMean(at, fields.keys()));
    else if ((f as { hidden?: boolean }).hidden)
      bad(
        where,
        `the message would stand at '${at}', which is hidden`,
        `field: ${own.find((n) => !(fields.get(n) as { hidden?: boolean }).hidden) ?? '<a field of the form>'}`,
      );
  }
}

/** Why the whole can never be true, as far as one part alone tells it. */
function impossible(e: Expr, options: (field: string) => string[] | undefined): string | undefined {
  if (e.k !== 'bin') return undefined;
  if (e.op === 'and') return impossible(e.l, options) ?? impossible(e.r, options);
  if (e.op === 'or') {
    const l = impossible(e.l, options);
    return l && impossible(e.r, options) ? l : undefined;
  }
  const { l, r } = e;
  if (l.k === 'ref' && r.k === 'ref' && l.name === r.name && l.table === r.table)
    return ['<', '>', '!='].includes(e.op) ? `'${l.name}' is compared with itself` : undefined;
  const [ref, value] = l.k === 'ref' ? [l, r] : [r, l];
  if (e.op === '=' && ref.k === 'ref' && !ref.table && value.k === 'str') {
    const known = options(ref.name);
    if (known && !known.includes(value.v)) return `'${value.v}' is not an option of ${ref.name}`;
  }
  return undefined;
}
