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

export async function countLeft(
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
      const rows = await db.query<{ v: string; n: number; deleted: number }>(
        sql`SELECT ${col} AS v, count(*)::int AS n, ${deleted} AS deleted
          FROM ${ident(old!.schema, before!.name)}
          WHERE ${col} IS NOT NULL AND ${col} <> ALL(${c.options}::text[])
          GROUP BY 1 ORDER BY 2 DESC, 1`,
      );
      for (const r of rows.slice(0, SHOWN))
        out.push({
          target: `${t.name}.${c.name}`,
          code: 'MG014',
          message:
            `${r.n} record${r.n === 1 ? ' has' : 's have'} '${String(r.v).slice(0, 60)}', which is no option any more` +
            (r.deleted ? ` (${r.deleted} deleted)` : ''),
        });
      if (rows.length > SHOWN)
        out.push({
          target: `${t.name}.${c.name}`,
          code: 'MG014',
          message: `and ${rows.length - SHOWN} other values`,
        });
    }
  }
  return out;
}
/** Values told of one column. */
const SHOWN = 5;
