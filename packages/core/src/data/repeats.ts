// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Records that come back (faz-23/03, D-249): a person sets a rhythm on a record of an object with
 * `repeat: true`; a system job makes the copies due that day with the rights the person has then.
 */
import {
  REPEAT_EVERY,
  alongWith,
  copyValues,
  localDate,
  modelFor,
  nextRepeat,
  type ObjectDef,
  type RepeatEvery,
  type SpecModel,
} from '@specdesk/spec';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { HookError, type Hooks } from '../hooks/types.js';
import type { SystemJob } from '../jobs/runner.js';
import { createNotifier, type Notifier } from '../notify/notify.js';
import { PlatformError } from '../platform/service.js';
import { DataError } from './errors.js';
import { demand } from './permissions.js';
import { readableRecord, recordTitle } from './record-access.js';
import { createRecordService, type Ctx } from './records.js';
import { uuidv7 } from './uuid.js';
import { ValidationError } from './validate.js';

export const REPEATS_JOB = 'sd:repeats';
/** Copies of one record made in one run at most; what is left comes with the next run. */
const RUN_MAX = 60;
const LIST_MAX = 200;

export interface RepeatInput {
  every: RepeatEvery;
  /** Every `step` days, weeks, months or years (1–99). */
  step: number;
  /** The day of the next copy. */
  next_on: string;
  /** No copy after this day. */
  ends_on: string | null;
  /** Fields that start empty. */
  skip: string[];
}

export interface Repeat extends RepeatInput {
  id: string;
  object: string;
  record_id: string;
  /** Title of the record that comes back. */
  title: string;
  /** The first day of the rhythm: Jan 31 still counts after Feb 28. */
  starts_on: string;
  /** Whose rights the copies are made with. */
  by: { id: string; name: string };
  last_id: string | null;
  /** Why the copy that is due was not made. */
  problem: string | null;
}

type Row = {
  id: string;
  tenant_id: string;
  user_id: string;
  name: string;
  object: string;
  record_id: string;
  every: RepeatEvery;
  step: number;
  starts_on: string;
  ends_on: string | null;
  skip: string[];
  next_on: string;
  last_id: string | null;
  problem: string | null;
};

const isDay = (v: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  !Number.isNaN(Date.parse(v)) &&
  new Date(v).toISOString().slice(0, 10) === v;

const select = (where: ReturnType<typeof sql>) => sql`SELECT r.id, r.tenant_id, r.user_id,
    coalesce(u.full_name, u.email) AS name, r.object, r.record_id, r.every, r.step,
    r.starts_on::text, r.ends_on::text, r.skip, r.next_on::text, r.last_id, r.problem
  FROM sd_core.repeats r JOIN sd_core.users u ON u.id = r.user_id WHERE ${where}`;

/** The rhythms people set on records. Who may read a record sees its rhythm. */
export function createRepeats(db: Db, model: SpecModel, clock: () => Date = () => new Date()) {
  const app = model.app.name;
  const objectOf = (ctx: Ctx, name: string): ObjectDef => {
    const def = modelFor(model, ctx.roles).objects.find((o) => o.name === name);
    if (!def) throw new DataError(name, 'DA001', `unknown object '${name}'`);
    return def;
  };
  const of = (ctx: Ctx, object: string) =>
    sql`r.tenant_id = ${ctx.tenantId} AND r.app = ${app} AND r.object = ${object}`;
  const shown = (r: Row, def: ObjectDef, doc: Record<string, unknown>): Repeat => ({
    id: r.id,
    object: r.object,
    record_id: r.record_id,
    title: recordTitle(def, doc, r.record_id),
    every: r.every,
    step: r.step,
    starts_on: r.starts_on,
    next_on: r.next_on,
    ends_on: r.ends_on,
    skip: r.skip,
    by: { id: r.user_id, name: r.name },
    last_id: r.last_id,
    problem: r.problem,
  });
  const bad = (what: string) => {
    throw new PlatformError('repeat', 'PL037', what);
  };

  const get = async (tx: Db, ctx: Ctx, def: ObjectDef, id: string): Promise<Repeat | null> => {
    const doc = await readableRecord(tx, model, ctx, def, id);
    const [r] = await tx.query<Row>(select(sql`${of(ctx, def.name)} AND r.record_id = ${id}`));
    return r ? shown(r, def, doc) : null;
  };

  return {
    /** What repeats among the records of `object` the caller may read, soonest first. */
    async list(ctx: Ctx, object: string): Promise<Repeat[]> {
      const def = objectOf(ctx, object);
      demand(def, ctx.roles, 'read');
      const rows = await db.query<Row>(
        sql`${select(of(ctx, object))} ORDER BY r.next_on, r.id LIMIT ${LIST_MAX}`,
      );
      if (!rows.length) return [];
      const page = await createRecordService(db, model).list(ctx, object, {
        where: [{ field: 'id', op: 'in', value: rows.map((r) => r.record_id) }],
        limit: rows.length,
      });
      const docs = new Map(page.rows.map((d) => [d.id as string, d]));
      return rows.flatMap((r) => {
        const doc = docs.get(r.record_id);
        return doc ? [shown(r, def, doc)] : [];
      });
    },

    get: (ctx: Ctx, object: string, id: string): Promise<Repeat | null> =>
      get(db, ctx, objectOf(ctx, object), id),

    /** Sets or changes the rhythm of a record; from then on copies have the caller's rights. */
    async set(ctx: Ctx, object: string, id: string, i: RepeatInput): Promise<Repeat> {
      const def = objectOf(ctx, object);
      if (!def.repeat) bad(`records of ${object} do not repeat`);
      if (!ctx.userId) bad('only a person can set a rhythm');
      demand(def, ctx.roles, 'create');
      if (!REPEAT_EVERY.includes(i.every)) bad(`every must be one of ${REPEAT_EVERY.join(', ')}`);
      if (!Number.isInteger(i.step) || i.step < 1 || i.step > 99) bad('step must be 1 to 99');
      if (!isDay(i.next_on)) bad(`'${i.next_on}' is not a date YYYY-MM-DD`);
      if (i.next_on <= localDate(clock(), model.app.timezone))
        bad(`the next one on ${i.next_on} is not after today`);
      if (i.ends_on !== null && !isDay(i.ends_on)) bad(`'${i.ends_on}' is not a date YYYY-MM-DD`);
      if (i.ends_on !== null && i.ends_on < i.next_on) bad(`it ends before the next one`);
      const strange = i.skip.find((n) => !def.fields.some((f) => f.name === n));
      if (strange !== undefined) bad(`${object} has no field '${strange}'`);
      return db.transaction(async (tx) => {
        await readableRecord(tx, model, ctx, def, id);
        // The rhythm keeps its first day while nothing about it changes: after Feb 28 comes Mar 31.
        await tx.query(sql`INSERT INTO sd_core.repeats AS r
            (id, tenant_id, user_id, app, object, record_id, every, step, starts_on, ends_on, skip, next_on)
          VALUES (${uuidv7()}, ${ctx.tenantId}, ${ctx.userId!}, ${app}, ${object}, ${id}, ${i.every},
            ${i.step}, ${i.next_on}, ${i.ends_on}, ${i.skip}, ${i.next_on})
          ON CONFLICT (tenant_id, app, object, record_id) DO UPDATE SET
            user_id = excluded.user_id, every = excluded.every, step = excluded.step,
            ends_on = excluded.ends_on, skip = excluded.skip, next_on = excluded.next_on,
            problem = NULL,
            starts_on = CASE WHEN r.every = excluded.every AND r.step = excluded.step
              AND r.next_on = excluded.next_on THEN r.starts_on ELSE excluded.starts_on END`);
        return (await get(tx, ctx, def, id))!;
      });
    },

    /** Ends the rhythm of a record; what it made stays. */
    async remove(ctx: Ctx, object: string, id: string): Promise<void> {
      const def = objectOf(ctx, object);
      demand(def, ctx.roles, 'create');
      await db.transaction(async (tx) => {
        await readableRecord(tx, model, ctx, def, id);
        await tx.query(sql`DELETE FROM sd_core.repeats AS r
          WHERE ${of(ctx, object)} AND r.record_id = ${id}`);
      });
    },
  };
}
export type Repeats = ReturnType<typeof createRepeats>;

/** Refused with a reason a person can act on, not a failure of the machine. */
const refusal = (e: unknown): string | undefined =>
  e instanceof DataError ||
  e instanceof ValidationError ||
  e instanceof HookError ||
  e instanceof PlatformError
    ? e.message.split('\n').join('; ').slice(0, 500)
    : undefined;

export interface RepeatOptions {
  hooks?: Hooks;
  notifier?: Notifier;
}

/**
 * Makes the copies due on the day of `now` in the app's time zone and returns how many. The copy,
 * the next day of its rhythm and the notice are one transaction, so a restart or a second process
 * makes none twice. Days missed while the server was down get their copy each, dated as if it had
 * run. A refused copy stays due and is tried again every day; the person hears of it once.
 */
export async function makeRepeats(
  db: Db,
  model: SpecModel,
  now: Date,
  opts: RepeatOptions = {},
): Promise<number> {
  const app = model.app.name;
  const zone = model.app.timezone;
  const notifier = opts.notifier ?? createNotifier();
  const today = localDate(now, zone);
  const due = await db.query<{ id: string; object: string }>(sql`SELECT id, object
    FROM sd_core.repeats WHERE app = ${app} AND next_on <= ${today}::date ORDER BY next_on, id`);
  // Objects that no longer repeat keep their rhythms, unused, in case the setting comes back.
  const on = new Set(model.objects.filter((o) => o.repeat).map((o) => o.name));

  /** One copy; false when nothing is due any more. */
  const make = (id: string): Promise<boolean> =>
    db.transaction(async (tx) => {
      const [r] = await tx.query<Row>(
        sql`${select(sql`r.id = ${id} AND r.next_on <= ${today}::date`)} FOR UPDATE OF r`,
      );
      if (!r) return false;
      const ctx = await personOf(tx, r);
      const def = modelFor(model, ctx.roles).objects.find((o) => o.name === r.object);
      if (!def) throw new DataError(r.object, 'DA003', `record ${r.record_id} not found`);
      const doc = await readableRecord(tx, model, ctx, def, r.record_id);
      const own = def.fields.find((f) => f.type === 'date' && f.default === 'today');
      const from = own && doc[own.name];
      const made = localDate(new Date(doc['created_at'] as string), zone);
      const { values } = copyValues(def, doc, {
        day: r.next_on,
        date: alongWith(typeof from === 'string' ? from.slice(0, 10) : made, r.next_on, r.every),
        skip: r.skip,
      });
      const records = createRecordService(tx, model, {
        ...(opts.hooks ? { hooks: opts.hooks } : {}),
        notifier,
      });
      const copy = await records.insert(ctx, r.object, values, { now });
      const next = nextRepeat(r.starts_on, r.every, r.step, r.next_on);
      const last = r.ends_on !== null && next > r.ends_on;
      await tx.query(
        last
          ? sql`DELETE FROM sd_core.repeats WHERE id = ${r.id}`
          : sql`UPDATE sd_core.repeats SET next_on = ${next}::date, last_id = ${copy.id}, problem = NULL
              WHERE id = ${r.id}`,
      );
      await notifier.notify(tx, {
        tenantId: r.tenant_id,
        userIds: [r.user_id],
        app,
        object: r.object,
        recordId: copy.id,
        title: `Repeated: ${recordTitle(def, copy, copy.id)}${last ? ' (the last one)' : ''}`,
        link: `/${r.object}/${copy.id}`,
      });
      return true;
    });

  const refuse = (id: string, why: string) =>
    db.transaction(async (tx) => {
      const [r] = await tx.query<Row>(sql`UPDATE sd_core.repeats
        SET problem = ${why} WHERE id = ${id} AND problem IS DISTINCT FROM ${why}
        RETURNING tenant_id, user_id, object, record_id, next_on::text`);
      if (!r) return;
      await notifier.notify(tx, {
        tenantId: r.tenant_id,
        userIds: [r.user_id],
        app,
        object: r.object,
        recordId: r.record_id,
        title: `Not repeated on ${r.next_on}: ${why}`.slice(0, 300),
        link: `/${r.object}/_repeats`,
      });
    });

  let n = 0;
  const failed: unknown[] = [];
  for (const { id } of due.filter((d) => on.has(d.object)))
    for (let k = 0; k < RUN_MAX; k++) {
      try {
        if (!(await make(id))) break;
        n++;
      } catch (e) {
        const why = refusal(e);
        if (why === undefined) failed.push(e);
        else await refuse(id, why);
        break;
      }
    }
  if (failed.length)
    throw new Error(`${failed.length} repeated record(s) not made: ${String(failed[0])}`);
  return n;
}

/** The person as the app knows them now; refused when they may no longer sign in. */
async function personOf(tx: Db, r: Row): Promise<Ctx> {
  const [m] = await tx.query<{ roles: string[] }>(sql`SELECT m.roles FROM sd_core.memberships m
    JOIN sd_core.users u ON u.id = m.user_id AND u.active
    WHERE m.tenant_id = ${r.tenant_id} AND m.user_id = ${r.user_id} AND m.active`);
  if (!m) throw new DataError(r.object, 'DA003', `${r.name} is not active in this app any more`);
  return { tenantId: r.tenant_id, userId: r.user_id, roles: m.roles };
}

/** The daily job, right after midnight on the app's clock. */
export function repeatsJob(
  db: Db,
  /** Read at each run: the studio can change it while the server runs. */
  model: () => SpecModel,
  opts: () => RepeatOptions = () => ({}),
): SystemJob {
  return {
    name: REPEATS_JOB,
    cron: '5 0 * * *',
    run: async (now) => {
      await makeRepeats(db, model(), now, opts());
    },
  };
}
