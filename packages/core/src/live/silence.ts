// SPDX-License-Identifier: AGPL-3.0-or-later
/** Silencing the alerts of a record's live values (D-345), or of keys without a record (D-357). */
import type { SignalAlert, SpecModel } from '@specdesk/spec';
import { SILENCE_HOURS } from '../data/open-watches.js';
import { DataError } from '../data/errors.js';
import { createRecordService, type Ctx } from '../data/records.js';
import { access, withinLimits } from '../data/permissions.js';
import { goodKey } from './signals.js';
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
  /**
   * Signals that have alerts and that the caller may read; of one with `of` the records they may
   * read (D-364), which are silenced one by one on their page.
   */
  keys(ctx: Ctx): Promise<KeySilence[]>;
  /** The alerts of these keys of one such signal; null: be told again. */
  setKeys(
    ctx: Ctx,
    signal: string,
    keys: readonly string[],
    hours: number | null,
  ): Promise<KeySilence>;
}

/** What is silent of a signal; a key is what the source names it, with `of` the id of a record. */
export interface KeySilence {
  signal: string;
  /** The caller is told of it, and so may silence its keys; never with `of`. */
  told: boolean;
  silenced: { key: string; muted_until: string; muted_by: Named | null }[];
}
/** So many keys are silenced at once: more than a page shows. */
const KEYS_AT_ONCE = 200;
/** Silenced keys of one signal at most, whoever asks for more. */
const KEYS_MAX = 5000;

type Row = {
  key: string;
  muted_until: Date | string;
  id: string | null;
  email: string;
  full_name: string | null;
};
const item = (r: Row): KeySilence['silenced'][number] => ({
  key: r.key,
  muted_until: new Date(r.muted_until).toISOString(),
  muted_by: r.id ? { id: r.id, email: r.email, name: r.full_name } : null,
});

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

  function checked(hours: number | null): void {
    if (hours !== null && !(Number.isInteger(hours) && hours >= 1 && hours <= SILENCE_HOURS))
      throw new PlatformError('hours', 'PL051', `hours must be 1 to ${SILENCE_HOURS}`);
  }

  async function keys(ctx: Ctx, only?: string): Promise<KeySilence[]> {
    const signals = (model.app.signals ?? []).filter(
      (s) =>
        !s.of &&
        s.alerts &&
        (only === undefined || s.name === only) &&
        (!ctx.roles || s.read.some((r) => ctx.roles!.includes(r))) &&
        // A key made for some objects knows as little of it as `GET /_signals` tells it.
        withinLimits(ctx, s.name, 'read'),
    );
    if (!signals.length) return [];
    const rows = await db.query<
      Row & { signal: string }
    >(sql`SELECT s.signal, s.key, s.muted_until, u.id, u.email, u.full_name
      FROM sd_core.signal_key_silence s LEFT JOIN sd_core.users u ON u.id = s.muted_by
      WHERE s.tenant_id = ${ctx.tenantId} AND s.app = ${app}
        AND s.signal = ANY(${signals.map((s) => s.name)}::text[])
        AND s.muted_until > ${clock().toISOString()} ORDER BY s.key`);
    return signals.map((s) => ({
      signal: s.name,
      told: !ctx.roles || s.alerts!.some((a) => a.to.some((r) => ctx.roles!.includes(r))),
      silenced: rows.filter((r) => r.signal === s.name).map(item),
    }));
  }

  /** Records whose alerts are silent, of the signals the caller may read. */
  async function ofRecords(ctx: Ctx): Promise<KeySilence[]> {
    const signals = (model.app.signals ?? []).filter(
      (s) =>
        s.of &&
        s.alerts &&
        (!ctx.roles || s.read.some((r) => ctx.roles!.includes(r))) &&
        withinLimits(ctx, s.of, 'read') &&
        access(
          model.objects.find((o) => o.name === s.of)!,
          ctx.roles,
          'read',
        ) !== 'none',
    );
    if (!signals.length) return [];
    const names = [...new Set(signals.map((s) => s.of!))];
    const now = clock().toISOString();
    const rows: (Row & { object: string })[] = [];
    // The most are of what the caller may see: silences of others do not push theirs out.
    for (let from = 0; rows.length < KEYS_MAX; from += KEYS_MAX) {
      const page = await db.query<Row & { object: string }>(sql`SELECT s.object, s.record_id AS key,
          s.muted_until, u.id, u.email, u.full_name
        FROM sd_core.signal_silence s LEFT JOIN sd_core.users u ON u.id = s.muted_by
        WHERE s.tenant_id = ${ctx.tenantId} AND s.app = ${app}
          AND s.object = ANY(${names}::text[]) AND s.muted_until > ${now}
        ORDER BY s.muted_until DESC, s.object, s.record_id LIMIT ${KEYS_MAX} OFFSET ${from}`);
      const seen = new Map<string, Set<string>>();
      for (const object of new Set(page.map((r) => r.object))) {
        const ids = page.filter((r) => r.object === object).map((r) => r.key);
        seen.set(object, await records.readable(ctx, object, ids));
      }
      rows.push(...page.filter((r) => seen.get(r.object)!.has(r.key)));
      if (page.length < KEYS_MAX) break;
    }
    rows.length = Math.min(rows.length, KEYS_MAX);
    return signals.map((s) => ({
      signal: s.name,
      told: false,
      silenced: rows.filter((r) => r.object === s.of).map(item),
    }));
  }

  return {
    get,
    keys: async (ctx) => [...(await keys(ctx)), ...(await ofRecords(ctx))],
    async setKeys(ctx, signal, list, hours) {
      checked(hours);
      if (!(await keys(ctx, signal))[0]?.told)
        throw new PlatformError('signal', 'PL052', 'only who is told of its alerts silences them');
      const names = [...new Set(list)];
      if (!names.length || names.length > KEYS_AT_ONCE || !names.every(goodKey))
        throw new PlatformError('keys', 'PL051', `keys must be 1 to ${KEYS_AT_ONCE} names`);
      const of = sql`tenant_id = ${ctx.tenantId} AND app = ${app}`;
      if (hours === null)
        await db.query(sql`DELETE FROM sd_core.signal_key_silence
          WHERE ${of} AND signal = ${signal} AND key = ANY(${names}::text[])`);
      else {
        const until = new Date(clock().getTime() + hours * 3_600_000).toISOString();
        const [n] = await db.query<{ n: number }>(
          sql`SELECT count(*)::int AS n FROM sd_core.signal_key_silence
            WHERE ${of} AND signal = ${signal} AND muted_until > ${clock().toISOString()}
              AND key <> ALL(${names}::text[])`,
        );
        if (n!.n + names.length > KEYS_MAX)
          throw new PlatformError('keys', 'PL051', `${n!.n} keys are silenced already`);
        await db.query(sql`INSERT INTO sd_core.signal_key_silence
          (tenant_id, app, signal, key, muted_until, muted_by)
          SELECT ${ctx.tenantId}, ${app}, ${signal}, k, ${until}::timestamptz, ${ctx.userId ?? null}::uuid
          FROM unnest(${names}::text[]) k ORDER BY k
          ON CONFLICT (tenant_id, app, signal, key) DO UPDATE
            SET muted_until = excluded.muted_until, muted_by = excluded.muted_by`);
      }
      return (await keys(ctx, signal))[0]!;
    },
    async set(ctx, object, id, hours) {
      checked(hours);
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
