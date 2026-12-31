// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What is deleted for good (faz-21/02a, D-227): records stay in the database after a delete
 * and can be restored; with `keep_deleted: <days>` in app.yaml a daily job removes the ones
 * deleted longer ago, with their files.
 */
import { rewriteAudit } from './audit-chain.js';
import { recount } from './rollups.js';
import type { SpecModel } from '@specdesk/spec';
import { ident, join, sql, type Sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { storeWithNames } from './renames.js';
import { fileKey, filesOf } from '../files/service.js';
import { discard, noteGoing } from '../files/journal.js';
import type { FileStore } from '../files/store.js';
import type { SystemJob } from '../jobs/runner.js';
import { physicalOf, type Doc } from './records.js';

export const PURGE_JOB = 'sd:purge-deleted';
/** Records removed in one transaction. */
const BATCH = 200;
const DAY = 86_400_000;

/** Whether another record links to the row `d` of an object (a deleted one too, it may come back). */
export function linkedFrom(model: SpecModel, object: string): Sql {
  const { schema, tables } = physicalOf(model);
  const links = tables.flatMap((t) =>
    t.columns
      .filter((c) => !c.system && c.references?.table === object && !c.references.schema)
      .map(
        (c) =>
          sql`EXISTS (SELECT 1 FROM ${ident(schema, t.name)} r WHERE r.tenant_id = d.tenant_id
            AND r.${ident(c.name)} = d.id)`,
      ),
  );
  return links.length ? sql`(${join(links, ' OR ')})` : sql`false`;
}

/**
 * Removes a few records for good with all that is stored about them, except those another record
 * links to; `which` is a condition on the row `d`, asked for in the transaction. Returns how many.
 */
export async function purgeBatch(
  db: Db,
  model: SpecModel,
  object: string,
  which: (tx: Db) => Promise<Sql>,
  o: { files?: FileStore; after?: (tx: Db, gone: Doc[]) => Promise<void> } = {},
): Promise<number> {
  const app = model.app.name;
  const table = sql`${ident(physicalOf(model).schema, object)}`;
  const fields = model.objects.find((x) => x.name === object)!.fields;
  const keys: string[] = [];
  const rows = await db.transaction(async (tx) => {
    const gone = await tx.query<Doc & { tenant_id: string }>(
      sql`DELETE FROM ${table} WHERE id IN (SELECT d.id FROM ${table} d
        WHERE ${await which(tx)} AND NOT ${linkedFrom(model, object)}
        ORDER BY d.deleted_at, d.id LIMIT ${BATCH} FOR UPDATE SKIP LOCKED) RETURNING *`,
    );
    if (!gone.length) return gone;
    const ids = gone.map((r) => r.id);
    const of = sql`app = ${app} AND object = ${object} AND record_id = ANY(${ids}::uuid[])`;
    await tx.query(sql`DELETE FROM sd_core.comments WHERE ${of}`);
    await tx.query(sql`DELETE FROM sd_core.assignments WHERE ${of}`);
    // Emails and webhook calls about them that have left or failed; a waiting one still goes.
    await tx.query(sql`DELETE FROM sd_core.outbox WHERE status <> 'queued' AND (
      id IN (SELECT outbox_id FROM sd_core.sendings WHERE ${of})
      OR link = ANY(${ids.map((id) => `/${object}/${id}`)}::text[])
      OR (channel = 'webhook' AND substring(body from '"record_id":"([0-9a-f-]{36})"') = ANY(${ids}::text[])))`);
    await tx.query(sql`DELETE FROM sd_core.sendings WHERE ${of}`);
    await tx.query(sql`DELETE FROM sd_core.repeats WHERE ${of}`);
    await tx.query(sql`DELETE FROM sd_core.signal_silence WHERE ${of}`);
    await tx.query(sql`DELETE FROM sd_core.reminders WHERE ${of}`);
    await tx.query(sql`DELETE FROM sd_core.approvals WHERE ${of}`);
    await tx.query(sql`DELETE FROM sd_core.notifications WHERE ${of}`);
    await tx.query(sql`DELETE FROM sd_core.proposals WHERE app = ${app} AND object = ${object}
      AND (record_id = ANY(${ids}::uuid[]) OR result_id = ANY(${ids}::uuid[]))`);
    for (const tenant of new Set(gone.map((r) => r.tenant_id)))
      await rewriteAudit(tx, sql`tenant_id = ${tenant} AND ${of}`, () =>
        tx.query(sql`UPDATE sd_core.audit SET changes = '{}'::jsonb
          WHERE tenant_id = ${tenant} AND ${of} AND changes <> '{}'::jsonb RETURNING id`),
      );
    // Those of the trash counted no more; a time of keeping takes others too (D-279).
    for (const tenant of new Set(gone.map((r) => r.tenant_id)))
      await recount(
        tx,
        model,
        physicalOf(model),
        tenant,
        object,
        gone
          .filter((r) => r.tenant_id === tenant && r['deleted_at'] === null)
          .map((before) => ({ before })),
      );
    await o.after?.(tx, gone);
    for (const r of gone)
      for (const f of fields)
        if (f.type === 'attachment')
          for (const x of filesOf(r[f.name]))
            keys.push(fileKey({ tenantId: r.tenant_id }, object, x.id));
    if (o.files) await noteGoing(o.files, keys);
    return gone;
  });
  // After the commit: a file without a record is only waste, a record without its file a loss.
  if (o.files) await discard(storeWithNames(db, o.files), keys);
  return rows.length;
}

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
  const cutoff = before.toISOString();
  let total = 0;

  const batch = (object: string) =>
    purgeBatch(db, model, object, async () => sql`d.deleted_at < ${cutoff}`, {
      ...(files ? { files } : {}),
    });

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
