// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Numbers for the records from before `naming` (D-354): they are called by their id. Each gets the
 * number it would have had, by the time it was made, and its history says so.
 */
import type { ObjectDef, SpecModel } from '@specdesk/spec';
import { ident, sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { writeAudit } from './audit.js';
import { correctedName, recordName } from './naming.js';
import { physicalOf, type Doc } from './records.js';
import { ValidationError } from './validate.js';

const BATCH = 500;

const tableOf = (model: SpecModel, object: string) => {
  const { schema, tables } = physicalOf(model);
  return ident(schema, tables.find((t) => t.object === object && !t.parent)!.name);
};

/** How many records of an object with `naming` have no number, those in the trash too. */
export async function countUnnumbered(db: Db, model: SpecModel, def: ObjectDef): Promise<number> {
  if (def.naming === undefined) return 0;
  const [r] = await db.query<{ n: number }>(
    sql`SELECT count(*)::int AS n FROM ${tableOf(model, def.name)} WHERE record_name = id::text`,
  );
  return r!.n;
}

export interface Numbered {
  numbered: number;
  /** Those with nothing in a field that the number is made of. */
  left: number;
  first?: string;
  last?: string;
}

/** Every record without a number gets one; what is done stays done when it is stopped halfway. */
export async function numberRecords(db: Db, model: SpecModel, def: ObjectDef): Promise<Numbered> {
  const table = tableOf(model, def.name);
  const out: Numbered = { numbered: 0, left: 0 };
  let after: { at: string; id: string } | undefined;
  for (;;) {
    const rows = await db.transaction(async (tx) => {
      const list = await tx.query<Doc & { made: string; tenant_id: string }>(sql`
        SELECT *, created_at::text AS made FROM ${table}
        WHERE record_name = id::text ${after ? sql`AND (created_at, id) > (${after.at}::timestamptz, ${after.id}::uuid)` : sql``}
        ORDER BY created_at, id LIMIT ${BATCH} FOR UPDATE`);
      for (const row of list) {
        const tenant = row.tenant_id;
        const taken = async (name: string) =>
          (
            await tx.query(
              sql`SELECT id FROM ${table} WHERE tenant_id = ${tenant} AND record_name = ${name}`,
            )
          ).length > 0;
        const [old] =
          typeof row['amends'] === 'string'
            ? await tx.query<Doc>(
                sql`SELECT * FROM ${table} WHERE tenant_id = ${tenant} AND id = ${row['amends']}`,
              )
            : [];
        let name: string | undefined;
        try {
          if (old && old.record_name !== old.id) name = await correctedName(old, taken);
          else
            for (let before; ; before = name) {
              name = await recordName(tx, tenant, def, row, row.id, new Date(row.made));
              // An import may have brought this number; a pattern without a counter has no next.
              if (!(await taken(name))) break;
              if (name === before) {
                name = undefined;
                break;
              }
            }
        } catch (e) {
          if (!(e instanceof ValidationError)) throw e;
          name = undefined;
        }
        if (name === undefined) {
          out.left++;
          continue;
        }
        // The version stays: approvals are for it, and nobody's typing is in the way.
        await tx.query(sql`UPDATE ${table} SET record_name = ${name} WHERE id = ${row.id}`);
        await writeAudit(tx, {
          tenantId: tenant,
          userId: undefined,
          app: model.app.name,
          object: def.name,
          recordId: row.id,
          action: 'update',
          changes: { record_name: [null, name] },
        });
        out.numbered++;
        out.first ??= name;
        out.last = name;
      }
      return list;
    });
    if (rows.length < BATCH) return out;
    const end = rows[rows.length - 1]!;
    after = { at: end.made, id: end.id };
  }
}
