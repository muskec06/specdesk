// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The nightly look at the history (faz-35/07, D-352): `db verify` for each organisation, kept so
 * that its admins see it in the app, and a notice to them when something new does not fit.
 */
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import type { SystemJob } from '../jobs/runner.js';
import { createNotifier, membersWithRole, type Notifier } from '../notify/notify.js';
import { ADMIN_ROLE } from '../platform/service.js';
import { auditMisfits, type AuditFault } from './audit-chain.js';

export const HISTORY_JOB = 'sd:history';
/** What the notice is about: no record, so that every admin may read it. */
export const HISTORY_NOTICE = '_history';
/** Records named in the result; of more the number is told. */
export const HISTORY_FOUND = 200;

export interface HistoryMisfit {
  object: string;
  record_id: string;
  fault: AuditFault;
  /** Of the entry; null when none is left. */
  at: string | null;
}
export interface HistoryCheck {
  checked_at: string;
  /** Histories looked at, one per record. */
  records: number;
  /** How many of them do not fit. */
  misfits: number;
  /** The oldest ones, at most 200. */
  found: HistoryMisfit[];
}
/** The notice in a language; undefined: the first one of the app. */
export type SayHistory = (found: HistoryMisfit[], n: number, lang: string | undefined) => string;

const plain: SayHistory = (_found, n) =>
  `The history of ${n} record(s) was changed in the database, outside of the app`;

/** What the last look found; undefined before the first one. */
export async function lastHistoryCheck(
  db: Db,
  tenantId: string,
  app: string,
): Promise<HistoryCheck | undefined> {
  const [r] = await db.query<Omit<HistoryCheck, 'checked_at'> & { checked_at: string | Date }>(
    sql`SELECT checked_at, records, misfits, found FROM sd_core.history_checks
      WHERE tenant_id = ${tenantId} AND app = ${app}`,
  );
  return r && { ...r, checked_at: new Date(r.checked_at).toISOString() };
}

/** Looks at the history of every organisation; returns how many records are newly out of line. */
export async function checkHistories(
  db: Db,
  app: string,
  now: Date,
  o: { notifier?: Notifier; say?: SayHistory } = {},
): Promise<number> {
  const notifier = o.notifier ?? createNotifier();
  const tenants = await db.query<{ id: string }>(sql`SELECT id FROM sd_core.tenants ORDER BY id`);
  let news = 0;
  let failed: unknown;
  for (const { id } of tenants)
    try {
      news += await look(id);
    } catch (e) {
      // The others are still looked at; the job fails after them and is tried again.
      failed ??= e;
    }
  if (failed !== undefined) throw failed as Error;
  return news;

  async function look(tenantId: string): Promise<number> {
    // Changes of the organisation itself belong to no app.
    const of = sql`a.tenant_id = ${tenantId} AND a.app IN (${app}, '')`;
    const bad = await auditMisfits(db, of);
    const [heads] = await db.query<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM sd_core.audit_heads a WHERE ${of}`,
    );
    const found = bad
      .slice(0, HISTORY_FOUND)
      .map(({ object, record_id, fault, at }): HistoryMisfit => ({
        object,
        record_id,
        fault,
        at: at && new Date(at).toISOString(),
      }));
    return db.transaction(async (tx) => {
      const before = await lastHistoryCheck(tx, tenantId, app);
      await tx.query(sql`INSERT INTO sd_core.history_checks
          (tenant_id, app, checked_at, records, misfits, found)
        VALUES (${tenantId}, ${app}, ${now.toISOString()}, ${heads!.n}, ${bad.length},
          ${JSON.stringify(found)}::jsonb)
        ON CONFLICT (tenant_id, app) DO UPDATE SET checked_at = excluded.checked_at,
          records = excluded.records, misfits = excluded.misfits, found = excluded.found`);
      // Changed again at an earlier entry, or in another way: that is news too.
      const key = (f: HistoryMisfit) => `${f.object}/${f.record_id}/${f.fault}/${f.at ?? ''}`;
      const known = new Set(before?.found.map(key));
      const fresh = found.filter((f) => !known.has(key(f)));
      // Beyond those that are named only their number tells that there are more.
      const n = Math.max(fresh.length, bad.length - (before?.misfits ?? 0));
      if (n <= 0) return 0;
      const people = await membersWithRole(tx, tenantId, ADMIN_ROLE);
      const langs = await tx.query<{ id: string; lang: string | null }>(
        sql`SELECT id, lang FROM sd_core.users WHERE id = ANY(${people}::uuid[]) ORDER BY id`,
      );
      for (const lang of new Set(langs.map((u) => u.lang)))
        await notifier.notify(tx, {
          tenantId,
          userIds: langs.filter((u) => u.lang === lang).map((u) => u.id),
          app,
          object: HISTORY_NOTICE,
          title: (o.say ?? plain)(fresh, n, lang ?? undefined),
          link: '/admin/organisation',
        });
      return n;
    });
  }
}

/** Every night, at a time when few work: it reads the whole history. */
export function historyJob(
  db: Db,
  app: string,
  o: { notifier?: Notifier; say?: SayHistory; onFound?: (n: number) => void } = {},
): SystemJob {
  return {
    name: HISTORY_JOB,
    cron: '41 2 * * *',
    run: async (now) => {
      const n = await checkHistories(db, app, now, o);
      if (n) o.onFound?.(n);
    },
  };
}
