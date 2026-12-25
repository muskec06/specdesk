// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * How many stored records break a rule between fields (faz-29/01, D-283). They stay as they are:
 * a rule is asked when a value it reads changes. One with today() or now() is not counted, as
 * its records get old by themselves.
 */
import { brokenChecks, timed, type SpecModel } from '@specdesk/spec';
import { ident, sql } from '../db/sql.js';
import type { Db, Row } from '../db/types.js';
import type { PhysicalSchema } from '../schema/physical.js';

const BATCH = 500;

export interface BrokenCheck {
  object: string;
  check: string;
  count: number;
  /** One of them, by its number. */
  example: string;
}

/** All tenants together; before a migration a column that is still to come counts as empty. */
export async function countBrokenChecks(
  db: Db,
  model: SpecModel,
  schema: PhysicalSchema,
): Promise<BrokenCheck[]> {
  const out: BrokenCheck[] = [];
  for (const object of model.objects) {
    const checks = (object.checks ?? []).filter((c) => !timed(c.must));
    const main = schema.tables.find((t) => t.object === object.name && !t.parent);
    if (!checks.length || !main) continue;
    const there = async (table: string) => {
      const [r] = await db.query<{ yes: boolean }>(
        sql`SELECT to_regclass(${`"${schema.schema}"."${table}"`}) IS NOT NULL AS yes`,
      );
      return r!.yes;
    };
    if (!(await there(main.name))) continue;
    const children = [];
    for (const t of schema.tables)
      if (t.object === object.name && t.parent && (await there(t.name))) children.push(t);
    const def = { ...object, checks };
    const found = new Map<string, BrokenCheck>();
    let last: string | undefined;
    for (;;) {
      const rows = await db.query(
        sql`SELECT * FROM ${ident(schema.schema, main.name)} WHERE deleted_at IS NULL${
          last ? sql` AND id > ${last}` : sql``
        } ORDER BY id LIMIT ${BATCH}`,
      );
      if (!rows.length) break;
      last = rows.at(-1)!['id'] as string;
      const byId = new Map<string, Row>(rows.map((r) => [r['id'] as string, { ...r }]));
      for (const c of children) {
        for (const r of byId.values()) r[c.parent!.field] = [];
        for (const r of await db.query(
          sql`SELECT * FROM ${ident(schema.schema, c.name)}
            WHERE parent_id = ANY(${[...byId.keys()]}::uuid[]) ORDER BY parent_id, idx`,
        ))
          (byId.get(r['parent_id'] as string)![c.parent!.field] as Row[]).push(r);
      }
      for (const r of byId.values())
        for (const c of brokenChecks(def, r, undefined, new Date())) {
          const one = found.get(c.name);
          if (one) one.count++;
          else
            found.set(c.name, {
              object: object.name,
              check: c.name,
              count: 1,
              example: String(r['record_name']),
            });
        }
    }
    out.push(...found.values());
  }
  return out;
}
