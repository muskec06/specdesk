// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Backfill of stored computed values (D-069): every row of an object, all tenants, in
 * batches of 500, inside the migration transaction. No version bump, no audit rows.
 */
import { computeRows, computeTop, computePlan, type SpecModel } from '@specdesk/spec';
import { ident, join, sql } from '../db/sql.js';
import type { Db, Row } from '../db/types.js';
import type { PhysicalSchema } from '../schema/physical.js';

const BATCH = 500;

/** Recomputes the stored computed fields of one object; returns the rows updated. */
export async function recomputeObject(
  tx: Db,
  model: SpecModel,
  schema: PhysicalSchema,
  object: string,
  now = new Date(),
): Promise<number> {
  const def = model.objects.find((o) => o.name === object);
  const main = schema.tables.find((t) => t.object === object && !t.parent);
  if (!def || !main) return 0;
  const plan = computePlan(def);
  const children = schema.tables.filter((t) => t.object === object && t.parent);
  const S = schema.schema;
  let last: string | undefined;
  let n = 0;
  for (;;) {
    const rows = await tx.query(
      sql`SELECT * FROM ${ident(S, main.name)}${last ? sql` WHERE id > ${last}` : sql``} ORDER BY id LIMIT ${BATCH}`,
    );
    if (!rows.length) break;
    last = rows[rows.length - 1]!['id'] as string;
    const ids = rows.map((r) => r['id'] as string);
    const kids = new Map<string, Map<string, Row[]>>();
    for (const c of children) {
      const field = c.parent!.field;
      const byParent = new Map<string, Row[]>();
      for (const r of await tx.query(
        sql`SELECT * FROM ${ident(S, c.name)} WHERE parent_id = ANY(${ids}::uuid[]) ORDER BY parent_id, idx`,
      ))
        byParent.set(r['parent_id'] as string, [
          ...(byParent.get(r['parent_id'] as string) ?? []),
          r,
        ]);
      kids.set(field, byParent);
      const steps = plan.rows.get(field);
      if (!steps) continue;
      for (const list of byParent.values()) {
        computeRows(def, field, list, now);
        for (const r of list)
          await tx.query(
            sql`UPDATE ${ident(S, c.name)} SET ${join(steps.map((s) => sql`${ident(s.field.name)} = ${r[s.field.name] ?? null}`))} WHERE id = ${r['id'] as string}`,
          );
      }
    }
    if (plan.top.length)
      for (const r of rows) {
        const doc: Record<string, unknown> = { ...r };
        for (const [field, byParent] of kids) doc[field] = byParent.get(r['id'] as string) ?? [];
        const values = computeTop(def, doc, now);
        await tx.query(
          sql`UPDATE ${ident(S, main.name)} SET ${join(Object.entries(values).map(([k, v]) => sql`${ident(k)} = ${v ?? null}`))} WHERE id = ${r['id'] as string}`,
        );
      }
    n += rows.length;
  }
  return n;
}
