// SPDX-License-Identifier: AGPL-3.0-or-later
/** Silencing the alerts of one record's live values for some hours (D-345). */
import type { SignalAlert, SpecModel } from '@specdesk/spec';
import { SILENCE_HOURS } from '../data/open-watches.js';
import { DataError } from '../data/errors.js';
import { createRecordService, type Ctx } from '../data/records.js';
import type { Named } from '../data/stand-ins.js';
import { isUuid } from '../data/uuid.js';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { PlatformError } from '../platform/service.js';

export interface RecordSilence {
  /** Nobody is told of its live values until then; null: people are told. */
  muted_until: string | null;
  muted_by: Named | null;
  /** The caller is told of them, and so may silence them. */
  told: boolean;
}

export interface SignalSilence {
  /** For who may read the record (else DA003); undefined: it has no alerts the caller could know of. */
  get(ctx: Ctx, object: string, id: string): Promise<RecordSilence | undefined>;
  /** For some hours from now; null: be told again. */
  set(ctx: Ctx, object: string, id: string, hours: number | null): Promise<RecordSilence>;
}

export function createSignalSilence(
  db: Db,
  model: SpecModel,
  clock: () => Date = () => new Date(),
): SignalSilence {
  const app = model.app.name;
  const records = createRecordService(db, model);

  async function get(ctx: Ctx, object: string, id: string): Promise<RecordSilence | undefined> {
    if (!isUuid(id) || !(await records.readable(ctx, object, [id])).has(id))
      throw new DataError(object, 'DA003', `record ${id} not found`);
    const alerting = (model.app.signals ?? []).filter((s) => s.of === object && s.alerts);
    const signals = alerting.filter(
      (s) => !ctx.roles || s.read.some((r) => ctx.roles!.includes(r)),
    );
    if (!signals.length) return undefined;
    const fields = model.objects.find((o) => o.name === object)!.fields.map((f) => f.name);
    const to = signals.flatMap((s) => s.alerts!.flatMap((a: SignalAlert) => a.to));
    let told = !ctx.roles || to.some((r) => !fields.includes(r) && ctx.roles!.includes(r));
    const people = to.filter((f) => fields.includes(f));
    if (!told && ctx.userId && people.length) {
      // As the server: who is named is told, whether they may read the field or not.
      const doc = await records.get({ tenantId: ctx.tenantId }, object, id);
      told = people.some((f) => doc?.[f] === ctx.userId);
    }
    // It silences them all: nobody silences a value that they do not see.
    if (signals.length < alerting.length) told = false;
    const [row] = await db.query<{
      muted_until: Date | string;
      id: string | null;
      email: string;
      full_name: string | null;
    }>(sql`SELECT s.muted_until, u.id, u.email, u.full_name
      FROM sd_core.signal_silence s LEFT JOIN sd_core.users u ON u.id = s.muted_by
      WHERE s.tenant_id = ${ctx.tenantId} AND s.app = ${app} AND s.object = ${object}
        AND s.record_id = ${id} AND s.muted_until > ${clock().toISOString()}`);
    return {
      muted_until: row ? new Date(row.muted_until).toISOString() : null,
      muted_by: row?.id ? { id: row.id, email: row.email, name: row.full_name } : null,
      told,
    };
  }

  return {
    get,
    async set(ctx, object, id, hours) {
      if (hours !== null && !(Number.isInteger(hours) && hours >= 1 && hours <= SILENCE_HOURS))
        throw new PlatformError('hours', 'PL051', `hours must be 1 to ${SILENCE_HOURS}`);
      if (!(await get(ctx, object, id))?.told)
        throw new PlatformError(
          'record',
          'PL052',
          'only who is told of its alerts and sees all these values silences them',
        );
      const of = sql`${ctx.tenantId}, ${app}, ${object}, ${id}`;
      if (hours === null)
        await db.query(sql`DELETE FROM sd_core.signal_silence
          WHERE (tenant_id, app, object, record_id) = (${of})`);
      else {
        const until = new Date(clock().getTime() + hours * 3_600_000).toISOString();
        await db.query(sql`INSERT INTO sd_core.signal_silence
          (tenant_id, app, object, record_id, muted_until, muted_by)
          VALUES (${of}, ${until}, ${ctx.userId ?? null})
          ON CONFLICT (tenant_id, app, object, record_id) DO UPDATE
            SET muted_until = excluded.muted_until, muted_by = excluded.muted_by`);
      }
      return (await get(ctx, object, id))!;
    },
  };
}
