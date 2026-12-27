// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Records in the way of a unique index that is still to come (faz-31/05, D-306): those of one
 * tenant with the same values. Deleted ones and those with an empty value do not count, as in the
 * index itself.
 */
import { ident, join, sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import type { PhysicalSchema } from '../schema/physical.js';

export interface Taken {
  object: string;
  fields: string[];
  /** Records that share their values with another one. */
  count: number;
  /** Two of them, by number. */
  example: string[];
}

export const takenLine = (t: Taken): string =>
  `${t.count} records have the same ${t.fields.join(', ')} as another one, e.g. ${t.example.join(' and ')}`;

export async function countTaken(
  db: Db,
  schema: PhysicalSchema,
  only: { object?: string; tenantId?: string } = {},
): Promise<Taken[]> {
  const out: Taken[] = [];
  for (const t of schema.tables) {
    if (t.parent || (only.object && t.object !== only.object)) continue;
    const news = t.indexes.filter((i) => i.unique && !i.columns.includes('record_name'));
    if (!news.length) continue;
    const there = async (name: string) =>
      new Set(
        (
          await db.query<{ name: string }>(
            sql`SELECT column_name AS name FROM information_schema.columns
              WHERE table_schema = ${schema.schema} AND table_name = ${name}`,
          )
        ).map((c) => c.name),
      );
    // Before the migration the object and its fields may still have their old names.
    let table = t.name;
    let columns = await there(table);
    if (!columns.size && t.renamedFrom) columns = await there((table = t.renamedFrom));
    if (!columns.size) continue;
    const built = new Set(
      (
        await db.query<{ name: string }>(
          sql`SELECT indexname AS name FROM pg_indexes WHERE schemaname = ${schema.schema}`,
        )
      ).map((i) => i.name),
    );
    for (const i of news) {
      if (built.has(i.name)) continue;
      const fields = i.columns.filter((c) => c !== 'tenant_id');
      const cols = fields.map((f) => {
        const from = t.columns.find((c) => c.name === f)?.renamedFrom;
        return columns.has(f) ? f : from && columns.has(from) ? from : undefined;
      });
      // A field still to come is empty everywhere.
      if (cols.some((c) => c === undefined)) continue;
      const names = cols.map((c) => ident(c!));
      const [r] = await db.query<{ n: number | null; example: string[] | null }>(
        sql`SELECT sum(n)::int AS n, (array_agg(names ORDER BY at DESC))[1:1] AS example FROM (
          SELECT count(*) AS n, max(created_at) AS at,
            (array_agg(record_name ORDER BY created_at, id))[1] || chr(10) ||
            (array_agg(record_name ORDER BY created_at, id))[2] AS names
          FROM ${ident(schema.schema, table)}
          WHERE deleted_at IS NULL${columns.has('replaced_by') ? sql` AND replaced_by IS NULL` : sql``}${
            only.tenantId ? sql` AND tenant_id = ${only.tenantId}` : sql``
          }${join(
            names.map((c) => sql` AND ${c} IS NOT NULL`),
            '',
          )}
          GROUP BY tenant_id, ${join(names)} HAVING count(*) > 1) x`,
      );
      if (r?.n)
        out.push({
          object: t.object,
          fields,
          count: Number(r.n),
          example: String(r.example?.[0] ?? '').split('\n'),
        });
    }
  }
  return out;
}
