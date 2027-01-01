// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Reports by email (faz-21/03, D-229): a person asks for a report daily, weekly or monthly.
 * Every morning a system job builds the due ones with the rights the person has then and
 * queues them in the outbox. What a report looks like as an email is given in (`build`).
 */
import { nextRun, parseCron, type AppDef } from '@specdesk/spec';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import type { Ctx } from '../data/records.js';
import { isUuid, uuidv7 } from '../data/uuid.js';
import type { SystemJob } from '../jobs/runner.js';
import { PlatformError } from '../platform/service.js';

export const REPORT_MAILS_JOB = 'sd:report-mails';
/** Report emails one person can have. */
export const REPORT_MAILS_MAX = 20;

/** When each kind goes out, on the app's clock: every day, on Mondays, on the first of the month. */
const CRON = { day: '0 5 * * *', week: '0 5 * * 1', month: '0 5 1 * *' } as const;
/** What it needs of an app. */
type AppRef = Pick<AppDef, 'name' | 'timezone'>;
/** The files a report comes as. */
export const REPORT_FORMATS = ['xlsx', 'pdf'] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];
export type ReportEvery = keyof typeof CRON;
export const REPORT_EVERY = Object.keys(CRON) as ReportEvery[];

export type ReportMailInput = {
  object: string;
  view: string;
  /** Filters on top of the report's own, as in its address. */
  query: string;
  every: ReportEvery;
  /** No email when the report has no rows. */
  skip_empty: boolean;
  /** With the report as a file (faz-25/01b). */
  attach?: boolean;
  /** Which file (faz-36/05); Excel when not given. */
  format?: ReportFormat;
};

export type ReportMail = ReportMailInput & {
  id: string;
  next_run_at: string;
  last_sent_at: string | null;
  /** Why the last one was not sent, e.g. the report is gone or may not be read any more. */
  problem: string | null;
};

const following = (every: ReportEvery, now: Date, zone?: string) =>
  nextRun(parseCron(CRON[every]), now, zone).toISOString();
/** The day it goes out next: what `$month-1` in its filter counts from. */
export const dayOf = (m: Pick<ReportMail, 'next_run_at'>, now: Date): Date =>
  new Date(Math.max(new Date(m.next_run_at).getTime(), now.getTime()));
const COLS = sql`id, object, view, query, every, skip_empty, attach, format, next_run_at,
  last_sent_at, problem`;

/** A person's own report emails. The caller checks that the report can be read. */
export function createReportMails(
  db: Db,
  { name: app, timezone }: AppRef,
  clock: () => Date = () => new Date(),
) {
  const mine = (ctx: Ctx) => sql`tenant_id = ${ctx.tenantId} AND user_id = ${ctx.userId ?? null}
    AND app = ${app}`;
  return {
    list: (ctx: Ctx): Promise<ReportMail[]> =>
      db.query<ReportMail>(
        sql`SELECT ${COLS} FROM sd_core.report_mails WHERE ${mine(ctx)} ORDER BY id`,
      ),

    /** Adds one; the same report with the same filter is changed instead. */
    save: (ctx: Ctx, i: ReportMailInput): Promise<ReportMail> =>
      db.transaction(async (tx) => {
        // One at a time per person, so the limit holds.
        await tx.query(sql`SELECT 1 FROM sd_core.memberships
          WHERE tenant_id = ${ctx.tenantId} AND user_id = ${ctx.userId!} FOR UPDATE`);
        const next = following(i.every, clock(), timezone);
        // `a[gt]=1` and `a%5Bgt%5D=1` ask the same.
        const same = (q: string) => new URLSearchParams(q).toString();
        const was = (
          await tx.query<{ id: string; query: string }>(sql`SELECT id, query
            FROM sd_core.report_mails WHERE ${mine(ctx)} AND object = ${i.object}
              AND view = ${i.view} ORDER BY id`)
        ).find((m) => same(m.query) === same(i.query));
        const [changed] = await tx.query<ReportMail>(sql`UPDATE sd_core.report_mails
          SET every = ${i.every}, skip_empty = ${i.skip_empty}, attach = ${i.attach ?? false},
            format = ${i.format ?? 'xlsx'},
            next_run_at = ${next}, problem = NULL
          WHERE id = ${was?.id ?? null}
          RETURNING ${COLS}`);
        if (changed) return changed;
        const [n] = await tx.query<{ n: number }>(
          sql`SELECT count(*)::int AS n FROM sd_core.report_mails WHERE ${mine(ctx)}`,
        );
        if (n!.n >= REPORT_MAILS_MAX)
          throw new PlatformError('report', 'PL035', `${REPORT_MAILS_MAX} report emails at most`);
        const [r] = await tx.query<ReportMail>(sql`INSERT INTO sd_core.report_mails
          (id, tenant_id, user_id, app, object, view, query, every, skip_empty, attach, format,
            next_run_at)
          VALUES (${uuidv7()}, ${ctx.tenantId}, ${ctx.userId!}, ${app}, ${i.object}, ${i.view},
            ${i.query}, ${i.every}, ${i.skip_empty}, ${i.attach ?? false}, ${i.format ?? 'xlsx'},
            ${next}) RETURNING ${COLS}`);
        return r!;
      }),

    /**
     * Sends one of them now, also an empty one, as it will ask on its day (`$month-1`) with the
     * numbers of today (faz-44/04). When it goes by itself stays; a second click within a minute
     * sends nothing.
     */
    async sendNow(ctx: Ctx, id: string, build: BuildReport): Promise<{ problem?: string }> {
      const now = clock();
      const [r] = isUuid(id)
        ? await db.query<
            Pick<Due, 'email' | 'lang' | keyof ReportMail>
          >(sql`SELECT r.*, u.email, u.lang
            FROM sd_core.report_mails r JOIN sd_core.users u ON u.id = r.user_id
            WHERE r.id = ${id} AND r.tenant_id = ${ctx.tenantId}
              AND r.user_id = ${ctx.userId ?? null} AND r.app = ${app}`)
        : [];
      if (!r) throw new PlatformError('report', 'PL036', `report email ${id} not found`);
      const built = await build(ctx, r, r.lang, dayOf(r, now), now);
      if ('problem' in built) return { problem: built.problem };
      await db.transaction(async (tx) => {
        const [mine] = await tx.query(sql`UPDATE sd_core.report_mails
          SET last_sent_at = ${now.toISOString()} WHERE id = ${r.id} AND (last_sent_at IS NULL
            OR last_sent_at < ${new Date(now.getTime() - 60_000).toISOString()}) RETURNING id`);
        if (mine) await queueMail(tx, ctx.tenantId, r, built);
      });
      return {};
    },

    async remove(ctx: Ctx, id: string): Promise<void> {
      const gone = isUuid(id)
        ? await db.query(
            sql`DELETE FROM sd_core.report_mails WHERE ${mine(ctx)} AND id = ${id} RETURNING id`,
          )
        : [];
      if (!gone.length) throw new PlatformError('report', 'PL036', `report email ${id} not found`);
    },
  };
}
export type ReportMails = ReturnType<typeof createReportMails>;

/** A report as an email, or why it cannot be made (shown to the person, tried again next time). */
export type BuiltReport =
  | {
      subject: string;
      text: string;
      html: string;
      empty: boolean;
      file?: { name: string; content: Buffer };
      /** What the link asks when a condition of the saved one has gone. */
      query?: string;
    }
  | { problem: string };
export type BuildReport = (
  ctx: Ctx,
  mail: ReportMailInput,
  lang: string | null,
  /** What its filters count from. */
  now: Date,
  /** When it is made, when that is not `now`: on its paper and in the name of its file. */
  made?: Date,
) => Promise<BuiltReport>;

/** Puts a built report into the outbox for its person. */
async function queueMail(
  tx: Db,
  tenantId: string,
  r: Pick<Due, 'object' | 'view' | 'query' | 'email' | 'lang'>,
  mail: Exclude<BuiltReport, { problem: string }>,
): Promise<void> {
  const query = mail.query ?? r.query;
  const link = `/${r.object}/views/${r.view}${query ? `?${query}` : ''}`;
  await tx.query(sql`INSERT INTO sd_core.outbox
    (id, tenant_id, channel, recipient, subject, body, html, link, lang, file, file_name)
    VALUES (${uuidv7()}, ${tenantId}, 'email', ${r.email}, ${mail.subject}, ${mail.text},
      ${mail.html}, ${link}, ${r.lang}, ${mail.file?.content ?? null}, ${mail.file?.name ?? null})`);
}

/**
 * Moves report emails that wait to the clock of the app's time zone, for when it changed
 * (at the start of a server). Those already due stay due.
 */
export async function alignReportMails(
  db: Db,
  { name, timezone }: AppRef,
  now: Date = new Date(),
): Promise<void> {
  for (const every of REPORT_EVERY) {
    const next = following(every, now, timezone);
    await db.query(sql`UPDATE sd_core.report_mails SET next_run_at = ${next}
      WHERE app = ${name} AND every = ${every} AND next_run_at > ${now.toISOString()}
        AND next_run_at <> ${next}`);
  }
}

type Due = ReportMail & {
  tenant_id: string;
  user_id: string;
  email: string;
  lang: string | null;
  roles: string[];
  active: boolean;
};

/**
 * Queues the report emails due at `now` and returns how many. Each one moves to its next time
 * in the transaction that queues it, so a restart or a second process never sends it twice, and
 * several missed times give one email. An unexpected failure leaves its row due and is thrown
 * at the end, after the others.
 */
export async function queueReportMails(
  db: Db,
  { name: app, timezone }: AppRef,
  build: BuildReport,
  now: Date,
): Promise<number> {
  const due = await db.query<Due>(sql`SELECT r.*, u.email, u.lang, coalesce(m.roles, '{}') AS roles,
      (u.active AND coalesce(m.active, false)) AS active
    FROM sd_core.report_mails r JOIN sd_core.users u ON u.id = r.user_id
    LEFT JOIN sd_core.memberships m ON m.user_id = r.user_id AND m.tenant_id = r.tenant_id
    WHERE r.app = ${app} AND r.next_run_at <= ${now.toISOString()} ORDER BY r.next_run_at, r.id`);
  let queued = 0;
  const failed: unknown[] = [];
  for (const r of due) {
    try {
      const ctx: Ctx = { tenantId: r.tenant_id, userId: r.user_id, roles: r.roles };
      const built = r.active ? await build(ctx, r, r.lang, now) : undefined;
      const problem = built && 'problem' in built ? built.problem.slice(0, 500) : null;
      const mail = built && !('problem' in built) && !(built.empty && r.skip_empty) ? built : null;
      await db.transaction(async (tx) => {
        const [mine] = await tx.query(sql`UPDATE sd_core.report_mails
          SET next_run_at = ${following(r.every, now, timezone)}, problem = ${problem},
            last_sent_at = ${mail ? now.toISOString() : r.last_sent_at}
          WHERE id = ${r.id} AND next_run_at <= ${now.toISOString()} RETURNING id`);
        if (!mine || !mail) return;
        await queueMail(tx, r.tenant_id, r, mail);
        queued++;
      });
    } catch (e) {
      failed.push(e);
    }
  }
  if (failed.length)
    throw new Error(`${failed.length} report email(s) not made: ${String(failed[0])}`);
  return queued;
}

/** The daily job (05:00); only with a mail server. */
export function reportMailsJob(db: Db, app: AppRef, build: BuildReport): SystemJob {
  return {
    name: REPORT_MAILS_JOB,
    cron: CRON.day,
    run: async (now) => {
      await queueReportMails(db, app, build, now);
    },
  };
}
