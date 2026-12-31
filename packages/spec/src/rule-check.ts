// SPDX-License-Identifier: AGPL-3.0-or-later
/** Checks of `checks` in an object file (faz-29/01). */
import type { z } from 'zod';
import { checkExpr, ExprError, exprRefs, parseExpr, type Expr, type ExprScope } from './expr.js';
import { filterRefs } from './filter.js';
import type { ParsedObject } from './load-fields.js';
import type { checkSchema } from './schema.js';
import type { PathSeg } from './source.js';
import { didYouMean } from './util.js';

/** SD056, and the EX codes of the formula. */
export function checkChecks(
  o: ParsedObject,
  scope: ExprScope,
  /** Checks the filter of a rule about other records; a hint when there is no such object. */
  other: (at: PathSeg[], none: string, where: string) => string | undefined,
): void {
  const fields = new Map(o.fields.map((f) => [f.name, f.def]));
  for (const [name, c] of Object.entries(o.def.checks ?? {})) {
    const path = ['checks', name];
    const bad = (at: PathSeg[], message: string, hint?: string) =>
      o.src.diag('SD056', at, message, { hint });
    if (c.must === undefined || c.none !== undefined) {
      guard(name, c);
      continue;
    }
    for (const k of ['where', 'on'] as const)
      if (c[k] !== undefined) bad([...path, k], `'${k}' goes with none, not with must`);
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

  /** `none`: no other record may meet `where`. */
  function guard(name: string, c: z.infer<typeof checkSchema>): void {
    const path = ['checks', name];
    const bad = (at: PathSeg[], message: string, hint?: string) =>
      o.src.diag('SD056', at, message, { hint });
    if (c.none === undefined)
      return bad(path, `'${name}' asks nothing`, 'must: a <= b, or none: <object> with where');
    if (c.must !== undefined) return bad(path, `'${name}' has must and none`, 'make two rules');
    if (c.where === undefined)
      return bad(path, "none needs 'where'", 'where: customer={customer}&status=open');
    const hint = other([...path, 'where'], c.none, c.where);
    if (hint !== undefined)
      return bad([...path, 'none'], `object '${c.none}' not found`, hint || undefined);
    if (/\$user\b/.test(c.where))
      bad([...path, 'where'], 'a rule is the same for everybody: $user has no place in it');
    const refs = filterRefs(c.where);
    if (!refs.length && !c.on)
      bad(
        [...path, 'where'],
        'it names no value of the record, so it is the same for every one',
        'name one: customer={customer}',
      );
    const ways = Object.keys((o.def.workflow?.transitions ?? {}) as object);
    for (const [i, t] of (c.on ?? []).entries())
      if (!ways.includes(t))
        bad([...path, 'on', i], `'${t}' is not a transition`, didYouMean(t, ways));
    const at = c.field ?? refs[0];
    const f = at === undefined ? undefined : fields.get(at);
    if (!f)
      bad(
        [...path, ...(c.field === undefined ? [] : ['field'])],
        at === undefined
          ? `'${name}' does not say where its message stands`
          : `'${at}' is not a field of ${o.def.object}`,
        at === undefined ? 'field: <a field of the form>' : didYouMean(at, fields.keys()),
      );
    else if ((f as { hidden?: boolean }).hidden && !c.on)
      bad(
        [...path, 'field'],
        `the message would stand at '${at}', which is hidden`,
        'field: <a field of the form>',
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
