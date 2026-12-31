// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Backfill of stored computed values (D-069): every row of an object, all tenants, in
 * batches of 500, inside the migration transaction. No version bump, no audit rows.
 */
import {
  computeRows,
  copiesOver,
  computeTop,
  computePlan,
  liveCopies,
  rollupsOf,
  rollupsOver,
  type ObjectDef,
  type SpecModel,
} from '@specdesk/spec';
import { ident, join, sql } from '../db/sql.js';
import { writeCopies } from '../data/copies.js';
import { brokenLimit, countsOf, nameOf } from '../data/rollups.js';
import type { Db, Row } from '../db/types.js';
import type { PhysicalSchema } from '../schema/physical.js';

const BATCH = 500;

/**
 * The objects to work out: a new formula also changes the copies that follow it, and both the
 * sums over them (D-279, D-284). A copy never follows a copy or a count, so three rounds do.
 */
export function recomputeOrder(model: SpecModel, objects: readonly string[]): string[] {
  const first = [...new Set(objects)];
  const copying = new Set(first.flatMap((o) => copiesOver(model, o).map((g) => g.def.name)));
  const counting = new Set(
    [...first, ...copying].flatMap((o) => rollupsOver(model, o).map((g) => g.parent.name)),
  );
  return [...first, ...copying, ...counting];
}

/** A record the new formula or count does not fit. */
export class LimitError extends Error {
  constructor(
    def: ObjectDef,
    row: Row,
    { field, rule }: NonNullable<ReturnType<typeof brokenLimit>>,
  ) {
    super(
      `${nameOf(def, row)}: '${field.name}' must be ${rule}; correct the record or the limit first`,
    );
  }
}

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
  const counted = rollupsOf(def).length > 0;
  const copies = liveCopies(model, object);
  if (copies.length)
    await writeCopies(tx, model, schema, def, copies, sql`true`, () => Promise.resolve(), 'fresh');
  let last: string | undefined;
  let n = 0;
  for (;;) {
    const rows = await tx.query(
      sql`SELECT * FROM ${ident(S, main.name)}${last ? sql` WHERE id > ${last}` : sql``} ORDER BY id LIMIT ${BATCH}`,
    );
    if (!rows.length) break;
    last = rows[rows.length - 1]!['id'] as string;
    const ids = rows.map((r) => r['id'] as string);
    const counts = counted ? await countsOf(tx, model, schema, def, ids) : undefined;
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
      const steps = plan.rows.get(field)?.filter((s) => !s.open);
      if (!steps?.length) continue;
      const byId = new Map(rows.map((r) => [r['id'], r]));
      for (const [parent, list] of byParent) {
        computeRows(def, field, list, now, byId.get(parent)!, { stored: true });
        for (const r of list)
          await tx.query(
            sql`UPDATE ${ident(S, c.name)} SET ${join(steps.map((s) => sql`${ident(s.field.name)} = ${r[s.field.name] ?? null}`))} WHERE id = ${r['id'] as string}`,
          );
      }
    }
    if (plan.top.length || counts)
      for (const r of rows) {
        const own = counts?.get(r['id'] as string);
        const doc: Record<string, unknown> = { ...r, ...own };
        for (const [field, byParent] of kids) doc[field] = byParent.get(r['id'] as string) ?? [];
        const values = { ...own, ...computeTop(def, doc, now, 'stored') };
        if (!Object.keys(values).length) continue;
        const broken = brokenLimit(def, values);
        if (broken) throw new LimitError(def, r, broken);
        await tx.query(
          sql`UPDATE ${ident(S, main.name)} SET ${join(Object.entries(values).map(([k, v]) => sql`${ident(k)} = ${v ?? null}`))} WHERE id = ${r['id'] as string}`,
        );
      }
    n += rows.length;
  }
  return n;
}
