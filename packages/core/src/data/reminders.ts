// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Reminders from dates (faz-24/02): an object's `reminders` say whom to tell so many days before
 * or after one of its dates. A daily system job sends each once per record, rule and date; the
 * `emails` with a date (faz-28/01) go the same way.
 */
import {
  AMEND_FIELDS,
  localDate,
  type EmailRule,
  type ObjectDef,
  type Reminder,
  type SpecModel,
} from '@specdesk/spec';
import { ident, sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import type { SystemJob } from '../jobs/runner.js';
import { queueEmails } from '../notify/emails.js';
import { createNotifier, noticeUsers, type Notifier } from '../notify/notify.js';
import { rowCondition } from './conditions.js';
import { formatQueryIssue, parseQuery } from './query.js';
import { ruleTitle } from './notices.js';
import { memberView } from './record-access.js';
import { createRecordService, physicalOf, type Ctx, type Doc } from './records.js';

export const REMINDERS_JOB = 'sd:reminders';
export const REMINDERS_CRON = '10 6 * * *';
/** A reminder missed while the server was down is still sent this many days later. */
const CATCH_UP = 7;
/** How far back `lateReminders` looks: what waited longer is nobody's reminder any more. */
const LATE_DAYS = 90;
const PAGE = 500;

const shift = (day: string, n: number): string => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * The dates a rule speaks up for on `today`. Before: up to the day itself, so a contract entered
 * late is still announced. After: a week long, so a new rule does not dig up years.
 */
export function reminderDays(
  r: Pick<Reminder, 'before' | 'after'>,
  today: string,
  /** The first day whose notices still go: an admin asks for those of data that came late. */
  since?: string,
): [string, string] {
  const from =
    since !== undefined && since < shift(today, -CATCH_UP) ? since : shift(today, -CATCH_UP);
  if (r.after !== undefined) return [shift(from, -r.after), shift(today, -r.after)];
  return [r.before ? today : from, shift(today, r.before ?? 0)];
}

/** What a rule looks at in a span of days, as the query of a list. */
function askOf(
  def: ObjectDef,
  r: { date: string; where?: string },
  [from, to]: readonly [string, string],
): URLSearchParams {
  const params = new URLSearchParams(r.where ?? '');
  params.append(`${r.date}[gte]`, from);
  params.append(`${r.date}[lte]`, to);
  if (def.workflow?.amend) params.append(`${AMEND_FIELDS[1]}[null]`, 'true');
  if (def.fields.some((f) => f.revisable)) params.append('_current', 'true');
  return params;
}

export interface LateRule {
  tenantId: string;
  object: string;
  /** Of the reminder or the email. */
  name: string;
  email: boolean;
  n: number;
  /** The day the first of them should have gone. */
  first: string;
}

/**
 * Notices of the last months nobody got, because the record or the rule came after their day
 * (D-401): too old to go by themselves. An email counts whether it is on or not. Nothing for
 * `before`: "ends in 30 days" is not true any more once the day is over.
 */
export async function lateReminders(
  db: Db,
  model: SpecModel,
  now: Date,
  only: (object: string, tenantId?: string) => boolean = () => true,
): Promise<LateRule[]> {
  const app = model.app.name;
  const zone = model.app.timezone;
  const today = localDate(now, zone);
  const physical = physicalOf(model);
  const out: LateRule[] = [];
  for (const def of model.objects) {
    if (!only(def.name)) continue;
    const table = physical.tables.find((x) => x.name === def.name)!;
    const col = (f: string) => sql`d.${ident(f)}`;
    const rules = [
      ...(def.reminders ?? []).map((r) => ({ r, email: false })),
      ...(def.emails ?? []).filter(isDated).map((r) => ({ r, email: true })),
    ];
    for (const { r, email } of rules) {
      if (r.before) continue;
      const after = r.after ?? 0;
      const days = [shift(today, -after - LATE_DAYS), shift(today, -after - CATCH_UP - 1)] as const;
      const where = askOf(def, r, days).toString();
      const day =
        def.fields.find((f) => f.name === r.date)?.type === 'datetime'
          ? sql`(${col(r.date)} AT TIME ZONE ${zone ?? 'UTC'})::date`
          : col(r.date);
      const rows = await db.query<{ tenant_id: string; n: number; first: string }>(sql`SELECT
          d.tenant_id, count(*)::int AS n, min(${day})::text AS first
        FROM ${ident(physical.schema, def.name)} d
        WHERE d.deleted_at IS NULL AND ${rowCondition(def, table, [{ where }], { now }, col)!}
          AND NOT EXISTS (SELECT 1 FROM sd_core.reminders s WHERE s.tenant_id = d.tenant_id
            AND s.app = ${app} AND s.object = ${def.name} AND s.record_id = d.id
            AND s.name = ${email ? `email:${r.name}` : r.name} AND s.for_date = ${day})
        GROUP BY d.tenant_id ORDER BY d.tenant_id`);
      for (const x of rows)
        if (only(def.name, x.tenant_id))
          out.push({
            tenantId: x.tenant_id,
            object: def.name,
            name: r.name,
            email,
            n: x.n,
            first: shift(x.first, after),
          });
    }
  }
  return out;
}

/** Sends what is due on the day of `now` in the app's time zone; returns how many records. */
export async function sendReminders(
  db: Db,
  model: SpecModel,
  now: Date,
  notifier: Notifier = createNotifier(),
  o: {
    /** Also what `lateReminders` counts, from this day on (YYYY-MM-DD). */
    since?: string;
    tenantId?: string;
    /** Only some rules: by object and name of the reminder or the email. */
    only?: (object: string, name: string) => boolean;
  } = {},
): Promise<number> {
  const app = model.app.name;
  const zone = model.app.timezone;
  const today = localDate(now, zone);
  const records = createRecordService(db, model);
  const tenants = await db.query<{ id: string }>(sql`SELECT id FROM sd_core.tenants
    WHERE ${o.tenantId ?? null}::uuid IS NULL OR id = ${o.tenantId ?? null}::uuid ORDER BY id`);

  /** The rule and its date are noted in the transaction of the notice: a restart sends none twice. */
  const fresh = async (
    tx: Db,
    ctx: Ctx,
    def: ObjectDef,
    r: { date: string; name: string },
    doc: Doc,
  ): Promise<boolean> => {
    const date = localDay(doc[r.date], zone);
    const [row] = await tx.query(sql`INSERT INTO sd_core.reminders AS s
        (tenant_id, app, object, record_id, name, for_date)
      VALUES (${ctx.tenantId}, ${app}, ${def.name}, ${doc.id}, ${r.name}, ${date}::date)
      ON CONFLICT (tenant_id, app, object, record_id, name)
        DO UPDATE SET for_date = excluded.for_date WHERE s.for_date <> excluded.for_date
      RETURNING record_id`);
    return row !== undefined;
  };

  const send = (ctx: Ctx, def: ObjectDef, r: Reminder, doc: Doc): Promise<boolean> =>
    db.transaction(async (tx) => {
      if (!(await fresh(tx, ctx, def, r, doc))) return false;
      const told = new Set<string>();
      for (const rule of r.notify) {
        for (const id of await noticeUsers(tx, ctx.tenantId, def, doc, rule.to)) {
          if (told.has(id)) continue;
          // Each in their own words: a field somebody may not read stays empty in the text.
          const m = await memberView(tx, model, ctx, def, doc.id, { id });
          if (!m) continue;
          told.add(id);
          await notifier.notify(tx, {
            tenantId: ctx.tenantId,
            userIds: [id],
            app,
            object: def.name,
            recordId: doc.id,
            ...(await ruleTitle(tx, model, ctx, def, m.doc, rule.title, id)),
            link: `/${def.name}/${doc.id}`,
          });
        }
      }
      return true;
    });

  /** Noted only when the email is: one that is off today still goes when it is turned on. */
  const mail = (ctx: Ctx, def: ObjectDef, e: Dated<EmailRule>, doc: Doc): Promise<boolean> =>
    db
      .transaction(async (tx) => {
        // First the note: of two runs at once the second one waits here and finds it.
        // Names of reminders have no colon.
        if (!(await fresh(tx, ctx, def, { date: e.date, name: `email:${e.name}` }, doc)))
          return false;
        const what = { tenantId: ctx.tenantId, def, recordId: doc.id, now };
        if (!(await queueEmails(tx, model, physicalOf(model), what, { rule: e })))
          throw new NotQueued();
        return true;
      })
      .catch((x: unknown) => {
        if (x instanceof NotQueued) return false;
        throw x;
      });

  let n = 0;
  let failed: unknown;
  for (const def of model.objects)
    for (const { r, act } of [
      ...(def.reminders ?? []).map((r) => ({
        r,
        act: (ctx: Ctx, doc: Doc) => send(ctx, def, r, doc),
      })),
      ...(def.emails ?? []).filter(isDated).map((r) => ({
        r,
        act: (ctx: Ctx, doc: Doc) => mail(ctx, def, r, doc),
      })),
    ]) {
      if (o.only && !o.only(def.name, r.name)) continue;
      const params = askOf(def, r, reminderDays(r, today, o.since));
      params.append('sort', `${r.date},id`);
      const query = parseQuery(def, params, { now });
      if (Array.isArray(query))
        throw new Error(
          `reminder ${def.name}.${r.name}: ${query.map(formatQueryIssue).join('; ')}`,
        );
      for (const { id: tenantId } of tenants)
        try {
          for (let offset = 0; ; offset += PAGE) {
            const window = { ...query, limit: PAGE, offset };
            const page = await records.list({ tenantId }, def.name, window);
            for (const doc of page.rows) if (await act({ tenantId }, doc)) n++;
            if (page.rows.length < PAGE) break;
          }
        } catch (e) {
          // The rest is still sent; the job fails after it and is tried again.
          failed ??= e;
        }
    }
  if (failed !== undefined) throw failed as Error;
  return n;
}

/** Takes the note back. */
class NotQueued extends Error {}

type Dated<T> = T & { date: string };
const isDated = (e: EmailRule): e is Dated<EmailRule> => e.date !== undefined;

const localDay = (v: unknown, zone: string | undefined): string => {
  const text = String(v);
  return text.length > 10 ? localDate(new Date(text), zone) : text;
};

/** The daily job, early in the morning on the app's clock. */
export function remindersJob(
  db: Db,
  /** Read at each run: the studio can change it while the server runs. */
  model: () => SpecModel,
  notifier?: Notifier,
): SystemJob {
  return {
    name: REMINDERS_JOB,
    cron: REMINDERS_CRON,
    run: async (now) => {
      await sendReminders(db, model(), now, notifier);
    },
  };
}
