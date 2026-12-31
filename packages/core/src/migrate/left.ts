// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Records whose option goes, such as a state taken out of a workflow (faz-37/05, D-363): the rule
 * of the column would refuse them one by one, so they are counted before anything changes. Deleted
 * ones count too: they can come back.
 */
import { ident, sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import type { PhysicalSchema } from '../schema/physical.js';
import type { MigrationIssue } from './diff.js';

/** Fields that must have a value now, and that records there do not have (faz-39/03). */
export async function countMissing(
  db: Db,
  old: PhysicalSchema | undefined,
  next: PhysicalSchema,
  /** Records of others are told as such: a studio is one tenant's. */
  tenantId?: string,
): Promise<MigrationIssue[]> {
  const out: MigrationIssue[] = [];
  for (const t of next.tables) {
    const before =
      old?.tables.find((x) => x.name === t.name) ??
      old?.tables.find((x) => x.name === t.renamedFrom);
    for (const c of before ? t.columns : []) {
      if (c.nullable || c.system || c.fill !== undefined || c.computed !== undefined) continue;
      const was =
        before!.columns.find((x) => x.name === c.name) ??
        before!.columns.find((x) => x.name === c.renamedFrom);
      if (was && !was.nullable) continue;
      const own = tenantId ? sql`tenant_id = ${tenantId}` : sql`true`;
      const [r] = await db.query<{ n: number; others: number }>(
        sql`SELECT (count(*) FILTER (WHERE ${own}))::int AS n,
            (count(*) FILTER (WHERE NOT (${own})))::int AS others
          FROM ${ident(old!.schema, before!.name)}
          ${was ? sql`WHERE ${ident(was.name)} IS NULL` : sql``}`,
      );
      for (const [n, whose] of [
        [r!.n, ''],
        [r!.others, ' of other organisations'],
      ] as const)
        if (n)
          out.push({
            target: `${t.name.replace('__', '.')}.${c.name}`,
            code: 'MG016',
            message: `${n} record${n === 1 ? '' : 's'}${whose} ${n === 1 ? 'has' : 'have'} no value, and it is required now`,
          });
    }
  }
  return out;
}

export async function countLeft(
  db: Db,
  old: PhysicalSchema | undefined,
  next: PhysicalSchema,
  /** Only this tenant's values are told, of the others the number: a studio is one tenant's. */
  tenantId?: string,
): Promise<MigrationIssue[]> {
  const out: MigrationIssue[] = [];
  for (const t of next.tables) {
    const before =
      old?.tables.find((x) => x.name === t.name) ??
      old?.tables.find((x) => x.name === t.renamedFrom);
    for (const c of before ? t.columns : []) {
      const options = c.options ?? (c.check && c.list);
      if (!options) continue;
      const was =
        before!.columns.find((x) => x.name === c.name) ??
        before!.columns.find((x) => x.name === c.renamedFrom);
      // The same rule as before holds for what is there; other types are turned into text first.
      if (was?.type !== (c.list ? 'jsonb' : 'text') || was.check?.expr === c.check?.expr) continue;
      const col = ident(was.name);
      const deleted = before!.columns.some((x) => x.name === 'deleted_at')
        ? sql`count(deleted_at)::int`
        : sql`0`;
      // Of a multiselect each option that was chosen.
      const from = c.list
        ? sql`${ident(old!.schema, before!.name)} AS r, LATERAL jsonb_array_elements_text(
            CASE WHEN jsonb_typeof(r.${col}) = 'array' THEN r.${col} ELSE '[]' END) AS chosen(option)`
        : ident(old!.schema, before!.name);
      const value = c.list ? sql`chosen.option` : col;
      const left = sql`${from} WHERE ${value} IS NOT NULL AND ${value} <> ALL(${options}::text[])`;
      const own = tenantId ? sql` AND tenant_id = ${tenantId}` : sql``;
      const rows = await db.query<{ v: string; n: number; deleted: number; values: number }>(
        sql`SELECT *, (count(*) OVER ())::int AS values FROM (
            SELECT ${value} AS v, count(*)::int AS n, ${deleted} AS deleted FROM ${left}${own}
            GROUP BY 1) x ORDER BY n DESC, v LIMIT ${SHOWN}`,
      );
      for (const r of rows)
        out.push({
          target: `${t.name}.${c.name}`,
          code: 'MG014',
          message:
            `${r.n} record${r.n === 1 ? ' has' : 's have'} '${String(r.v)
              .slice(0, 60)
              .replace(/\p{Cc}/gu, ' ')}', which is no option any more` +
            (r.deleted ? ` (${r.deleted} deleted)` : ''),
        });
      const more = (rows[0]?.values ?? 0) - rows.length;
      if (more > 0)
        out.push({
          target: `${t.name}.${c.name}`,
          code: 'MG014',
          message: `and ${more} other value${more === 1 ? '' : 's'}`,
        });
      if (!tenantId) continue;
      const [others] = await db.query<{ n: number }>(
        sql`SELECT count(DISTINCT id)::int AS n FROM ${left} AND tenant_id <> ${tenantId}`,
      );
      if (others!.n)
        out.push({
          target: `${t.name}.${c.name}`,
          code: 'MG014',
          message: `${others!.n} record${others!.n === 1 ? '' : 's'} of other organisations ${others!.n === 1 ? 'has' : 'have'} a value that is no option any more`,
        });
    }
  }
  return out;
}
/** Values told of one column. */
const SHOWN = 5;
