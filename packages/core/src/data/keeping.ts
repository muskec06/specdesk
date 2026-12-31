// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Keeping times (faz-26/04, D-270): the spec says how long records of an object are kept
 * (`keep`) and whether they are then deleted for good or lose their personal fields. Nothing
 * goes before an admin has seen the list and turned the rule on; a rule that changes stops
 * until it is turned on again. A daily job does the work as the platform.
 */
import { keepCutoff, localDate, type Keep, type ObjectDef, type SpecModel } from '@specdesk/spec';
import { ident, sql, unsafeRaw, type Sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import type { FileStore } from '../files/store.js';
import type { SystemJob } from '../jobs/runner.js';
import { publishLive, rowOf } from '../live/live.js';
import { queueWebhooks } from '../notify/webhook.js';
import { PlatformError } from '../platform/service.js';
import { writeAudit } from './audit.js';
import { rowCondition } from './conditions.js';
import { createEraser } from './erase.js';
import { recordTitle } from './record-access.js';
import { physicalOf, type Doc } from './records.js';
import { linkedFrom, purgeBatch } from './trash.js';

export const KEEPING_JOB = 'sd:keeping';
/** Rows a list shows. */
const SHOWN = 20;
/** Records looked at for one step of the job. */
const BATCH = 100;
/** Days ahead a list counts what comes next. */
export const KEEPING_AHEAD = 30;

export interface KeepingRow {
  id: string;
  title: string;
  /** The day the time began to count (YYYY-MM-DD). */
  date: string;
  /** In the trash. */
  deleted: boolean;
  /** To delete, but another record links to it: it stays until that one goes. */
  linked: boolean;
}

export interface KeepingRule {
  object: string;
  keep: Keep;
  /** What an admin turns on: send it back with `on`, so that nobody turns on what they did not see. */
  rule: string;
  on: boolean;
  /** It was on, and the spec changed since: off until it is turned on again. */
  changed: boolean;
  /** Records whose time is over. */
  due: number;
  /** Of these, the ones that stay because another record links to them. */
  linked: number;
  /** More whose time is over within the next 30 days. */
  soon: number;
  /** The first ones, oldest first. */
  rows: KeepingRow[];
}

export const ruleText = (k: Keep): string =>
  JSON.stringify([k.after, k.for, k.then, k.where ?? null]);

export function createKeeping(db: Db, model: SpecModel, files?: FileStore) {
  const { schema, tables } = physicalOf(model);
  const app = model.app.name;
  const zone = model.app.timezone;
  const defs = model.objects.filter((o): o is ObjectDef & { keep: Keep } => o.keep !== undefined);

  const col = (field: string) => sql`d.${ident(field)}`;
  const dateOf = (def: ObjectDef & { keep: Keep }): Sql => {
    const f = def.fields.find((x) => x.name === def.keep.after);
    return f?.type === 'date'
      ? col(def.keep.after)
      : sql`(${col(def.keep.after)} AT TIME ZONE ${zone ?? 'UTC'}::text)::date`;
  };
  /** Rows `d` of the object whose time is over on `today`; closed and deleted ones count too. */
  const over = (def: ObjectDef & { keep: Keep }, tenantId: string, today: string, now: Date) => {
    const table = tables.find((t) => t.name === def.name)!;
    const where =
      def.keep.where === undefined
        ? undefined
        : rowCondition(def, table, [{ where: def.keep.where }], { now }, col);
    return sql`d.tenant_id = ${tenantId} AND ${dateOf(def)} <= ${keepCutoff(def.keep, today)}::date
      ${where ? sql`AND ${where}` : sql``}
      ${
        // Erased by the platform and not changed since.
        def.keep.then === 'erase'
          ? sql`AND NOT EXISTS (SELECT 1 FROM sd_core.audit a WHERE a.tenant_id = d.tenant_id
              AND a.app = ${app} AND a.object = ${def.name} AND a.record_id = d.id
              AND a.action = 'erase' AND a.user_id IS NULL AND a.at >= d.updated_at)`
          : sql``
      }`;
  };
  const tableOf = (def: ObjectDef) => sql`${ident(schema, def.name)}`;
  const linkedOf = (def: ObjectDef & { keep: Keep }): Sql =>
    def.keep.then === 'delete' ? linkedFrom(model, def.name) : sql`false`;
  const dayAhead = (today: string) => {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + KEEPING_AHEAD);
    return d.toISOString().slice(0, 10);
  };

  async function isOn(tx: Db, tenantId: string, def: ObjectDef & { keep: Keep }, lock = false) {
    const [row] = await tx.query<{ rule: string }>(sql`SELECT rule FROM sd_core.keeping
      WHERE tenant_id = ${tenantId} AND app = ${app} AND object = ${def.name}
      ${unsafeRaw(lock ? 'FOR SHARE' : '')}`);
    return row ? (row.rule === ruleText(def.keep) ? 'on' : 'changed') : 'off';
  }

  /** The rules of the app with what would go now; writes nothing. */
  async function list(tenantId: string, now = new Date()): Promise<KeepingRule[]> {
    const today = localDate(now, zone);
    const out: KeepingRule[] = [];
    for (const def of defs) {
      const state = await isOn(db, tenantId, def);
      const due = over(def, tenantId, today, now);
      // What is due now is among what is due in some days: one pass over the object counts all.
      const isDue = sql`${dateOf(def)} <= ${keepCutoff(def.keep, today)}::date`;
      const [n] = await db.query<{ due: number; linked: number; ahead: number }>(sql`
        SELECT count(*) FILTER (WHERE ${isDue})::int AS due,
          count(*) FILTER (WHERE ${isDue} AND ${linkedOf(def)})::int AS linked,
          count(*)::int AS ahead
        FROM ${tableOf(def)} d WHERE ${over(def, tenantId, dayAhead(today), now)}`);
      const rows = await db.query<Doc & { sd_day: string; sd_linked: boolean }>(sql`
        SELECT d.*, (${dateOf(def)})::text AS sd_day, ${linkedOf(def)} AS sd_linked
        FROM ${tableOf(def)} d WHERE ${due} ORDER BY sd_day, d.id LIMIT ${SHOWN}`);
      out.push({
        object: def.name,
        keep: def.keep,
        rule: ruleText(def.keep),
        on: state === 'on',
        changed: state === 'changed',
        due: n!.due,
        linked: n!.linked,
        soon: n!.ahead - n!.due,
        rows: rows.map((r) => ({
          id: r.id,
          title: recordTitle(def, r, r.id),
          date: r.sd_day,
          deleted: r['deleted_at'] !== null,
          linked: r.sd_linked,
        })),
      });
    }
    return out;
  }

  /** Turns a rule on or off; `rule` is the one the admin saw. */
  async function set(
    who: { tenantId: string; userId: string },
    object: string,
    on: boolean,
    rule?: string,
  ): Promise<void> {
    const def = defs.find((o) => o.name === object);
    if (!def)
      throw new PlatformError('keeping', 'PL046', `'${object}' has no keeping time in the spec`);
    if (on && rule !== ruleText(def.keep))
      throw new PlatformError('keeping', 'PL046', `the keeping time of '${object}' is another now`);
    await db.transaction(async (tx) => {
      const was = await isOn(tx, who.tenantId, def);
      if (on)
        await tx.query(sql`INSERT INTO sd_core.keeping (tenant_id, app, object, rule, user_id)
          VALUES (${who.tenantId}, ${app}, ${object}, ${rule!}, ${who.userId})
          ON CONFLICT (tenant_id, app, object) DO UPDATE
            SET rule = excluded.rule, user_id = excluded.user_id, at = clock_timestamp()`);
      else
        await tx.query(sql`DELETE FROM sd_core.keeping
          WHERE tenant_id = ${who.tenantId} AND app = ${app} AND object = ${object}`);
      if ((was === 'on') !== on)
        await writeAudit(tx, {
          tenantId: who.tenantId,
          userId: who.userId,
          app,
          object: '_keeping',
          recordId: who.userId,
          action: 'update',
          changes: { [object]: [was === 'on', on] },
        });
    });
  }

  /**
   * Does what is due under the rules that are on: small steps of their own, so a long list holds
   * nobody up. A record that fails is left for the next day, the others go on.
   */
  async function run(now = new Date()): Promise<{ erased: number; deleted: number }> {
    const today = localDate(now, zone);
    const eraser = createEraser(db, model, files);
    const done = { erased: 0, deleted: 0 };
    let failed: unknown;
    const tenants = await db.query<{ tenant_id: string }>(
      sql`SELECT DISTINCT tenant_id FROM sd_core.keeping WHERE app = ${app} ORDER BY tenant_id`,
    );
    for (const { tenant_id: tenantId } of tenants) {
      for (const def of defs.filter((o) => o.keep.then === 'erase')) {
        const skip: string[] = [];
        for (;;) {
          if ((await isOn(db, tenantId, def)) !== 'on') break;
          const rows = await db.query<{ id: string }>(sql`SELECT d.id FROM ${tableOf(def)} d
            WHERE ${over(def, tenantId, today, now)} AND d.id <> ALL(${skip}::uuid[])
            ORDER BY d.id LIMIT ${BATCH}`);
          for (const { id } of rows) {
            // Whatever happens, no record is tried twice in a run.
            skip.push(id);
            try {
              // Somebody may have opened it again or turned the rule off since the list was read.
              const still = async (tx: Db) =>
                (await isOn(tx, tenantId, def, true)) === 'on' &&
                (
                  await tx.query(sql`SELECT 1 FROM ${tableOf(def)} d
                    WHERE d.id = ${id} AND ${over(def, tenantId, today, now)} FOR UPDATE`)
                ).length > 0;
              if (await eraser.eraseRecord(tenantId, def.name, id, still)) done.erased++;
            } catch (e) {
              failed ??= e;
            }
          }
          if (rows.length < BATCH) break;
        }
      }
      // Deleting an order may free its customer: go round until nothing more goes.
      for (let round = -1; round !== done.deleted;) {
        round = done.deleted;
        for (const def of defs.filter((o) => o.keep.then === 'delete'))
          for (;;) {
            let n: number;
            try {
              n = await purgeBatch(
                db,
                model,
                def.name,
                async (tx) =>
                  (await isOn(tx, tenantId, def, true)) === 'on'
                    ? over(def, tenantId, today, now)
                    : sql`false`,
                {
                  ...(files ? { files } : {}),
                  after: async (tx, gone) => {
                    for (const row of gone) {
                      const of = { tenantId, object: def.name };
                      await writeAudit(tx, {
                        ...of,
                        userId: undefined,
                        app,
                        recordId: row.id,
                        action: 'delete',
                        changes: {},
                      });
                      if (row['deleted_at'] !== null) continue;
                      await publishLive(tx, {
                        tenant: tenantId,
                        app,
                        object: def.name,
                        id: row.id,
                        kind: 'record',
                        action: 'delete',
                        by: null,
                        ...(await rowOf(tx, def, [row])),
                      });
                      await queueWebhooks(tx, model, { ...of, event: 'delete', id: row.id });
                    }
                  },
                },
              );
            } catch (e) {
              failed ??= e;
              break;
            }
            done.deleted += n;
            if (!n) break;
          }
      }
    }
    if (failed !== undefined) throw failed as Error;
    return done;
  }

  return { list, set, run };
}
export type Keeping = ReturnType<typeof createKeeping>;

/** The nightly job (03:10 UTC); does nothing until an admin turned a rule on. */
export function keepingJob(
  db: Db,
  /** Read at each run: the studio can change it while the server runs. */
  model: () => SpecModel,
  o: { files?: FileStore; onDone?: (n: { erased: number; deleted: number }) => void } = {},
): SystemJob {
  return {
    name: KEEPING_JOB,
    cron: '10 3 * * *',
    run: async (now) => {
      const n = await createKeeping(db, model(), o.files).run(now);
      if (n.erased || n.deleted) o.onDone?.(n);
    },
  };
}
