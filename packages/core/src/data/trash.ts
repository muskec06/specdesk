// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What is deleted for good (faz-21/02a, D-227): records stay in the database after a delete
 * and can be restored; with `keep_deleted: <days>` in app.yaml a daily job removes the ones
 * deleted longer ago, with their files.
 */
import type { SpecModel } from '@specdesk/spec';
import { ident, join, sql } from '../db/sql.js';
import type { Db, Row } from '../db/types.js';
import { fileKey, filesOf } from '../files/service.js';
import type { FileStore } from '../files/store.js';
import type { SystemJob } from '../jobs/runner.js';
import { physicalOf } from './records.js';

export const PURGE_JOB = 'sd:purge-deleted';
/** Records removed in one transaction. */
const BATCH = 200;
const DAY = 86_400_000;

/**
 * Removes the records deleted before `before`, in every tenant: rows, child rows, comments,
 * assignments, notifications, proposals and files. The audit log keeps who did what and when,
 * without the values. A record another one still links to stays until that one goes (or links
 * elsewhere). Returns how many were removed.
 */
export async function purgeDeleted(
  db: Db,
  model: SpecModel,
  before: Date,
  files?: FileStore,
): Promise<number> {
  const { schema, tables } = physicalOf(model);
  const app = model.app.name;
  const cutoff = before.toISOString();
  let total = 0;

  const batch = async (object: string): Promise<number> => {
    const table = sql`${ident(schema, object)}`;
    const unused = tables.flatMap((t) =>
      t.columns
        .filter((c) => !c.system && c.references?.table === object && !c.references.schema)
        .map(
          (c) =>
            sql` AND NOT EXISTS (SELECT 1 FROM ${ident(schema, t.name)} r WHERE r.tenant_id = d.tenant_id AND r.${ident(c.name)} = d.id)`,
        ),
    );
    const rows = await db.transaction(async (tx) => {
      const gone = await tx.query<Row & { id: string; tenant_id: string }>(
        sql`DELETE FROM ${table} WHERE id IN (SELECT d.id FROM ${table} d
          WHERE d.deleted_at < ${cutoff}${unused.length ? join(unused, '') : sql``}
          ORDER BY d.deleted_at LIMIT ${BATCH} FOR UPDATE SKIP LOCKED) RETURNING *`,
      );
      if (!gone.length) return gone;
      const ids = gone.map((r) => r.id);
      const of = sql`app = ${app} AND object = ${object} AND record_id = ANY(${ids}::uuid[])`;
      await tx.query(sql`DELETE FROM sd_core.comments WHERE ${of}`);
      await tx.query(sql`DELETE FROM sd_core.assignments WHERE ${of}`);
      await tx.query(sql`DELETE FROM sd_core.sendings WHERE ${of}`);
      await tx.query(sql`DELETE FROM sd_core.repeats WHERE ${of}`);
      await tx.query(sql`DELETE FROM sd_core.reminders WHERE ${of}`);
      await tx.query(sql`DELETE FROM sd_core.approvals WHERE ${of}`);
      await tx.query(sql`DELETE FROM sd_core.notifications WHERE ${of}`);
      await tx.query(sql`DELETE FROM sd_core.proposals WHERE app = ${app} AND object = ${object}
        AND (record_id = ANY(${ids}::uuid[]) OR result_id = ANY(${ids}::uuid[]))`);
      await tx.query(sql`UPDATE sd_core.audit SET changes = '{}'::jsonb WHERE ${of}`);
      return gone;
    });
    // After the commit: a file without a record is only waste, a record without its file a loss.
    const fields = model.objects.find((o) => o.name === object)!.fields;
    if (files)
      for (const r of rows)
        for (const f of fields)
          if (f.type === 'attachment')
            for (const x of filesOf(r[f.name]))
              await files.delete(fileKey({ tenantId: r.tenant_id }, object, x.id));
    return rows.length;
  };

  // Removing an order may free its supplier: go round until nothing more goes.
  for (let round = -1; round !== total;) {
    round = total;
    for (const o of model.objects) for (let n = 0; (n = await batch(o.name)) > 0;) total += n;
  }
  return total;
}

/** The daily job (02:40 UTC) of an app with `keep_deleted`; undefined without it. */
export function purgeJob(
  db: Db,
  model: SpecModel,
  o: { files?: FileStore; cron?: string; onDone?: (removed: number) => void } = {},
): SystemJob | undefined {
  const days = model.app.keep_deleted;
  if (days === undefined) return undefined;
  return {
    name: PURGE_JOB,
    cron: o.cron ?? '40 2 * * *',
    run: async (now) => {
      const n = await purgeDeleted(db, model, new Date(now.getTime() - days * DAY), o.files);
      if (n) o.onDone?.(n);
    },
  };
}
