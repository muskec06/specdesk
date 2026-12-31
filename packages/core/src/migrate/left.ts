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
      const [r] = await db.query<{ n: number }>(
        sql`SELECT count(*)::int AS n FROM ${ident(old!.schema, before!.name)}
          ${was ? sql`WHERE ${ident(was.name)} IS NULL` : sql``}`,
      );
      if (!r!.n) continue;
      const path = `${t.name.replace('__', '.')}.${c.name}`;
      out.push({
        target: path,
        code: 'MG016',
        message: `${r!.n} record${r!.n === 1 ? ' has' : 's have'} no value, and it is required now`,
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
      if (!c.options) continue;
      const was =
        before!.columns.find((x) => x.name === c.name) ??
        before!.columns.find((x) => x.name === c.renamedFrom);
      // The same rule as before holds for what is there; other types are turned into text first.
      if (was?.type !== 'text' || was.check?.expr === c.check?.expr) continue;
      const col = ident(was.name);
      const deleted = before!.columns.some((x) => x.name === 'deleted_at')
        ? sql`count(deleted_at)::int`
        : sql`0`;
      const left = sql`${ident(old!.schema, before!.name)}
          WHERE ${col} IS NOT NULL AND ${col} <> ALL(${c.options}::text[])`;
      const own = tenantId ? sql` AND tenant_id = ${tenantId}` : sql``;
      const rows = await db.query<{ v: string; n: number; deleted: number; values: number }>(
        sql`SELECT *, (count(*) OVER ())::int AS values FROM (
            SELECT ${col} AS v, count(*)::int AS n, ${deleted} AS deleted FROM ${left}${own}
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
        sql`SELECT count(*)::int AS n FROM ${left} AND tenant_id <> ${tenantId}`,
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
