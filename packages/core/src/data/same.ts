// SPDX-License-Identifier: AGPL-3.0-or-later
/** Saves that leave a record as it is: no version and no line in the history for them (D-361). */
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import type { Ctx, Doc } from './records.js';

/** Thrown to take back a save that changed nothing. */
export class Same extends Error {}

/** Whether a save changed nothing the caller sees but who saved it last. */
export function same(before: Doc, after: Doc): boolean {
  const own = new Set(['version', 'updated_at', 'updated_by']);
  return Object.keys(before).every(
    (k) => own.has(k) || !(k in after) || JSON.stringify(before[k]) === JSON.stringify(after[k]),
  );
}

/** Whether the history of a record has a change written after the entry id `mark`. */
export async function changedSince(
  tx: Db,
  ctx: Ctx,
  app: string,
  object: string,
  id: string,
  mark: string,
): Promise<boolean> {
  const rows = await tx.query(sql`SELECT 1 FROM sd_core.audit
    WHERE tenant_id = ${ctx.tenantId} AND app = ${app} AND object = ${object} AND record_id = ${id}
      AND id > ${mark}::uuid AND changes <> '{}'::jsonb LIMIT 1`);
  return rows.length > 0;
}
