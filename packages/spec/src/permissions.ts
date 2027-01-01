// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  daySpans,
  filterField,
  ruleTerms,
  filterValue,
  meetsSpans,
  type FilterContext,
} from './filter.js';
import type { ObjectDef } from './model.js';
import type { Operation } from './schema.js';

/** Rows one role may reach: those it created (`own`) and/or those meeting `where` (D-195). */
export interface RowRule {
  own?: true;
  where?: string;
}

/**
 * What a caller may do on an object (D-030, D-034, D-195): nothing, every row of the tenant,
 * or the rows that meet one of the rules.
 */
export type Access = 'none' | 'all' | RowRule[];

/**
 * Access of `roles` to `op` on `object`. `roles` undefined means trusted code
 * (hooks, seeds, CLI); the API always passes the roles of the token. A record one creates is
 * one's own, so `only: own` does not limit `create`.
 */
export function access(
  object: ObjectDef,
  roles: readonly string[] | undefined,
  op: Operation,
): Access {
  if (roles === undefined) return 'all';
  const rules: RowRule[] = [];
  for (const role of roles) {
    const p = object.permissions[role];
    if (!p?.ops.includes(op)) continue;
    const own = p.only === 'own' && op !== 'create';
    if (!own && p.where === undefined) return 'all';
    rules.push({
      ...(own ? { own: true as const } : {}),
      ...(p.where === undefined ? {} : { where: p.where }),
    });
  }
  return rules.length ? rules : 'none';
}

/** True when `roles` may do `op` on `object` on at least some rows. */
export function can(
  object: ObjectDef,
  roles: readonly string[] | undefined,
  op: Operation,
): boolean {
  return access(object, roles, op) !== 'none';
}

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v);

/**
 * Whether a record meets a row filter, as the database would decide; a term that cannot be
 * applied matches nothing. For rules (`eq ne in null`, ranges on numbers and times).
 */
function meets(
  object: ObjectDef,
  where: string,
  doc: Readonly<Record<string, unknown>>,
  ctx: FilterContext,
): boolean {
  const terms = ruleTerms(where);
  const at = { timezone: object.timezone, ...ctx };
  return (
    terms.length > 0 &&
    terms.every((t) => {
      if (t.key === undefined) return false;
      const linked = object.linked?.[t.field];
      if (linked && !Object.hasOwn(doc, t.field)) return ctx.assumeLinked === true;
      const f = linked ?? filterField(object, t.field);
      if (!f || f.type === 'table' || f.type === 'attachment') return false;
      const one = (value: unknown): boolean => {
        const raw = iso(value);
        const empty = raw === null || raw === undefined;
        if (t.op === 'null') return t.value === String(empty);
        if (f.type === 'multiselect')
          return (
            t.op === 'has' &&
            Array.isArray(raw) &&
            t.value.split(',').some((x) => (raw as unknown[]).includes(x))
          );
        const values = t.op === 'in' ? t.value.split(',') : [t.value];
        const spans = daySpans(f, values, at);
        if (spans)
          return (
            values.every((v) => filterValue(f, v, at) !== undefined) &&
            meetsSpans(empty ? undefined : String(raw), t.op, spans)
          );
        const same = (x: string) => {
          const want = filterValue(f, x, at);
          if (want === undefined) return undefined;
          return empty ? NaN : order(f.type, raw, want);
        };
        if (t.op === 'in') return t.value.split(',').some((x) => same(x) === 0);
        const c = same(t.value);
        if (c === undefined) return false;
        switch (t.op) {
          case 'eq':
            return c === 0;
          case 'ne':
            return c !== 0; // empty is distinct from any value
          case 'gt':
            return c > 0;
          case 'gte':
            return c >= 0;
          case 'lt':
            return c < 0;
          case 'lte':
            return c <= 0;
          default:
            return false;
        }
      };
      const value = doc[t.field];
      // One row that meets it is enough.
      return linked?.rows ? Array.isArray(value) && value.some(one) : one(value);
    })
  );
}

function order(type: string, a: unknown, b: unknown): number {
  if (type === 'int' || type === 'decimal' || type === 'money') return Number(a) - Number(b);
  if (type === 'datetime') return Date.parse(String(a)) - Date.parse(String(b));
  const x = type === 'date' ? String(a).slice(0, 10) : String(a);
  const y = String(b);
  return x === y ? 0 : x < y ? -1 : 1;
}

/** Whether `a` covers this record (the server decides lists in the database). */
export function allows(
  object: ObjectDef,
  a: Access,
  doc: Readonly<Record<string, unknown>>,
  ctx: FilterContext = {},
): boolean {
  if (typeof a === 'string') return a === 'all';
  return a.some(
    (r) =>
      (r.own || r.where !== undefined) &&
      (!r.own || (!!ctx.userId && doc['created_by'] === ctx.userId)) &&
      (r.where === undefined || meets(object, r.where, doc, ctx)),
  );
}

/**
 * Those of `roles` that count on this record (D-409): a role limited to some rows says nothing
 * about the others, also when another role of the same person opens them.
 */
export function rolesOn(
  object: ObjectDef,
  roles: readonly string[],
  doc: Readonly<Record<string, unknown>>,
  ctx: FilterContext = {},
): string[] {
  return roles.filter((role) => {
    const p = object.permissions[role];
    if (!p || (p.only === undefined && p.where === undefined)) return true;
    const rule: RowRule = {
      ...(p.only === 'own' ? { own: true as const } : {}),
      ...(p.where === undefined ? {} : { where: p.where }),
    };
    return allows(object, [rule], doc, ctx);
  });
}

/** Fields named by the `where` rules for reading, whose values live updates carry (D-195). */
export function readRuleFields(object: ObjectDef): string[] {
  const names = Object.values(object.permissions)
    .filter((p) => p.where !== undefined && p.ops.includes('read'))
    .flatMap((p) => ruleTerms(p.where!).flatMap((t) => (t.key === undefined ? [] : [t.field])));
  return [...new Set(names)];
}
