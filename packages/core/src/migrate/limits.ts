// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Records a new `min`, `max`, `gt`, `lt` or `max_length` refuses (faz-41/02). The rule of the column
 * would hold the migration up with its own name, one record at a time; here they are counted before
 * anything changes. Deleted ones count too: the rule is for every row of the table.
 */
import type { SpecModel } from '@specdesk/spec';
import { rowCondition } from '../data/conditions.js';
import { ident, sql, unsafeRaw } from '../db/sql.js';
import type { Db } from '../db/types.js';
import type { Column, PhysicalSchema, Table } from '../schema/physical.js';
import { isWidening, type MigrationIssue } from './diff.js';
import { readSnapshot } from './store.js';

/** The parts `checkExpr` writes, as the spec says them, and the filter that finds who breaks one. */
const RULES: [RegExp, (n: string) => string, string | undefined][] = [
  [/^char_length\(.*\) <= (\d+)$/, (n) => `is longer than max_length ${n}`, undefined],
  [/ >= (\S+)$/, (n) => `is below min ${n}`, 'lt'],
  [/ <= (\S+)$/, (n) => `is above max ${n}`, 'gt'],
  [/ > (\S+)$/, (n) => `is not above gt ${n}`, 'lte'],
  [/ < (\S+)$/, (n) => `is not below lt ${n}`, 'gte'],
];
/** Records that are named; with more a filter finds them. */
const NAMED = 3;

const limitsOf = (c: Column): string[] =>
  c.check && !c.options && !c.list ? c.check.expr.split(' AND ') : [];

export async function countOutside(
  db: Db,
  old: PhysicalSchema | undefined,
  next: PhysicalSchema,
  /** Only this tenant's records are named, of the others there is the number: a studio is one tenant's. */
  tenantId?: string,
): Promise<MigrationIssue[]> {
  const out: MigrationIssue[] = [];
  if (!old) return out;
  const now = (t: Table): Table | undefined =>
    old.tables.find((x) => x.name === t.name) ?? old.tables.find((x) => x.name === t.renamedFrom);
  for (const t of next.tables) {
    const before = now(t);
    if (!before) continue;
    for (const c of t.columns) {
      // A worked out value follows its formula first; that says it then (MG012).
      if (!limitsOf(c).length || c.computed !== undefined) continue;
      const was =
        before.columns.find((x) => x.name === c.name) ??
        before.columns.find((x) => x.name === c.renamedFrom);
      if (!was || was.options || was.list || !isWidening(was.type, c.type)) continue;
      const known = new Set(limitsOf(was).map((e) => e.replace(`"${was.name}"`, `"${c.name}"`)));
      const parent = t.parent && next.tables.find((x) => x.name === t.parent!.table);
      const main = parent ? now(parent) : before;
      if (!main) continue;
      for (const rule of limitsOf(c).filter((e) => !known.has(e))) {
        const [form, say, op] = RULES.find(([re]) => re.test(rule))!;
        const limit = form.exec(rule)![1]!;
        const own = tenantId ? sql`r.tenant_id = ${tenantId}` : sql`true`;
        const [r] = await db.query<{
          n: number;
          deleted: number;
          others: number;
          names: string[] | null;
        }>(sql`SELECT (count(*) FILTER (WHERE own))::int AS n,
            (count(*) FILTER (WHERE own AND gone))::int AS deleted,
            (count(*) FILTER (WHERE NOT own))::int AS others,
            (array_agg(name ORDER BY gone, at DESC, id) FILTER (WHERE own))[1:${unsafeRaw(String(NAMED))}] AS names
          FROM (SELECT DISTINCT r.id, r.record_name AS name, r.created_at AS at,
              r.deleted_at IS NOT NULL AS gone, ${own} AS own
            FROM (SELECT id, tenant_id, record_name, created_at, deleted_at
              FROM ${ident(old.schema, main.name)}) r
            JOIN (SELECT ${ident(parent ? 'parent_id' : 'id')} AS of, ${ident(was.name)}::${unsafeRaw(c.type)} AS ${ident(c.name)}
              FROM ${ident(old.schema, before.name)}) v ON v.of = r.id
            WHERE NOT (${unsafeRaw(rule)})) x`);
        const target = `${t.name.replace('__', '.')}.${c.name}`;
        if (r!.n) {
          const more = r!.n > NAMED;
          const filter =
            more && op && !parent ? `; the filter ${was.name}[${op}]=${limit} finds them` : '';
          out.push({
            target,
            code: 'MG017',
            message:
              `${r!.n} record${r!.n === 1 ? ' has a value that' : 's have a value that'} ${say(limit)}` +
              `${r!.deleted ? ` (${r!.deleted} deleted)` : ''}: ${r!.names!.map(plain).join(', ')}${more ? ', …' : ''}${filter}`,
          });
        }
        if (r!.others)
          out.push({
            target,
            code: 'MG017',
            message: `${r!.others} record${r!.others === 1 ? '' : 's'} of other organisations ${r!.others === 1 ? 'has' : 'have'} a value that ${say(limit)}`,
          });
      }
    }
  }
  return out;
}

const plain = (s: string) => s.slice(0, 60).replace(/\p{Cc}/gu, ' ');

/** Records without a value that a form asks for (`require_if`). */
export interface Unasked {
  object: string;
  field: string;
  count: number;
  example: string;
}

/** Only the form asks: the records stay, and who saves one the next time fills it in. */
export async function countUnasked(
  db: Db,
  model: SpecModel,
  next: PhysicalSchema,
): Promise<Unasked[]> {
  const old = await readSnapshot(db, next.schema);
  const out = new Map<string, Unasked>();
  for (const v of model.views ?? []) {
    if (v.type !== 'form' || !v.rules) continue;
    const def = model.objects.find((o) => o.name === v.object);
    const t = next.tables.find((x) => x.name === v.object);
    const before =
      old?.tables.find((x) => x.name === v.object) ??
      old?.tables.find((x) => x.name === t?.renamedFrom);
    if (!def || !t || !before) continue;
    const col = (name: string) => {
      const c = t.columns.find((x) => x.name === name);
      const was =
        before.columns.find((x) => x.name === name) ??
        before.columns.find((x) => x.name === c?.renamedFrom);
      // One still to come is empty everywhere.
      return was ? sql`r.${ident(was.name)}` : sql`NULL::${unsafeRaw(c?.type ?? 'text')}`;
    };
    for (const [field, r] of Object.entries(v.rules)) {
      const key = `${v.object}.${field}`;
      if (r.require_if === undefined || r.require_if.includes('$') || out.has(key)) continue;
      if (!t.columns.some((c) => c.name === field)) continue;
      const asked = rowCondition(def, t, [{ where: r.require_if }], {}, col)!;
      const [n] = await db.query<{ n: number; example: string }>(
        sql`SELECT count(*)::int AS n, (array_agg(r.record_name ORDER BY r.created_at DESC, r.id))[1] AS example
          FROM ${ident(old!.schema, before.name)} r
          WHERE r.deleted_at IS NULL AND ${col(field)} IS NULL AND ${asked}`,
      );
      if (n!.n) out.set(key, { object: v.object, field, count: n!.n, example: plain(n!.example) });
    }
  }
  return [...out.values()];
}
