// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Everything of the organisation for an admin (faz-26/05b, D-272): asked for on the screen, made
 * in the background and kept for two days in the file store. Only the admin who asked fetches
 * it, with a ticket that the server gives for the password; the other admins are told.
 */
import { createHash, randomBytes } from 'node:crypto';
import { PassThrough, type Readable } from 'node:stream';
import type { SpecModel } from '@specdesk/spec';
import { writeAudit } from '../data/audit.js';
import { isUuid, uuidv7 } from '../data/uuid.js';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { TAKE_OUT_FOLDER, type FileStore } from '../files/store.js';
import type { SystemJob } from '../jobs/runner.js';
import { inAppChannel } from '../notify/notify.js';
import { ADMIN_ROLE, PlatformError } from '../platform/service.js';
import { takeOrganisationOut } from './organisation.js';

export const TAKE_OUT_JOB = 'sd:take-outs';
export const TAKE_OUT_AUDIT = '_take_out';
/** How long the file is kept. */
export const TAKE_OUT_HOURS = 48;
/** How long a ticket opens it, once. */
const TICKET_SECONDS = 60;
/** The one who makes it says so this often; three times silent and it counts as failed. */
const ALIVE_SECONDS = 30;

export interface TakeOut {
  id: string;
  status: 'running' | 'ready' | 'failed';
  asked_at: string;
  /** When the file goes; null until it is ready. */
  expires_at: string | null;
  bytes: number | null;
  /** Attachments in it, and those the store did not have. */
  files: number | null;
  missing: number | null;
}

interface Who {
  tenantId: string;
  userId: string;
}

const ASKED: Record<string, (name: string) => string> = {
  en: (name) => `${name} asked for a file with everything of the organisation`,
  tr: (name) => `${name} kuruluşun bütün verilerini bir dosyada istedi`,
};
const READY: Record<string, string> = {
  en: 'The file with everything of the organisation is ready',
  tr: 'Kuruluşun bütün verilerini içeren dosya hazır',
};

const hash = (ticket: string) => createHash('sha256').update(ticket).digest('hex');
const keyOf = (tenantId: string, id: string) => `${tenantId}/${TAKE_OUT_FOLDER}/${id}`;
/** Made by a server that is gone. */
const STALE = sql`status = 'running' AND alive_at < now() - make_interval(secs => ${ALIVE_SECONDS * 3})`;

export interface TakeOutOptions {
  files: FileStore;
  /** The app, as `appFiles` of the spec package gives it. */
  app: () => Iterable<{ path: string; data: Uint8Array }>;
  specdesk?: string;
  onError?: (e: unknown) => void;
}

export function createTakeOuts(db: Db, model: SpecModel, o: TakeOutOptions) {
  const app = model.app.name;
  const making = new Map<string, { stop: AbortController; done: Promise<void> }>();

  const tell = async (tx: Db, who: Who, id: string, to: 'me' | 'others') => {
    const people = await tx.query<{ id: string; lang: string | null }>(sql`
      SELECT u.id, u.lang FROM sd_core.memberships m JOIN sd_core.users u ON u.id = m.user_id
      WHERE m.tenant_id = ${who.tenantId} AND m.active AND u.active AND NOT u.integration
        AND ${to === 'me' ? sql`u.id = ${who.userId}` : sql`u.id <> ${who.userId} AND ${ADMIN_ROLE} = ANY(m.roles)`}`);
    const [by] = await tx.query<{ name: string }>(
      sql`SELECT coalesce(full_name, email) AS name FROM sd_core.users WHERE id = ${who.userId}`,
    );
    for (const p of people)
      await inAppChannel.deliver(tx, {
        tenantId: who.tenantId,
        userIds: [p.id],
        app,
        object: TAKE_OUT_AUDIT,
        recordId: id,
        title:
          to === 'me'
            ? (READY[p.lang ?? ''] ?? READY['en']!)
            : (ASKED[p.lang ?? ''] ?? ASKED['en']!)(by?.name ?? '?'),
        link: '/admin/organisation',
      });
  };
  const note = (
    tx: Db,
    who: Who,
    id: string,
    action: 'insert' | 'update' | 'delete',
    what: string,
  ) =>
    writeAudit(tx, {
      ...who,
      app,
      object: TAKE_OUT_AUDIT,
      recordId: id,
      action,
      changes: { take_out: [null, what] },
    });

  async function make(who: Who, id: string, signal: AbortSignal): Promise<void> {
    const key = keyOf(who.tenantId, id);
    const alive = setInterval(() => {
      void db
        .query(sql`UPDATE sd_core.take_outs SET alive_at = now() WHERE id = ${id}`)
        .catch(() => undefined);
    }, ALIVE_SECONDS * 1000);
    alive.unref();
    try {
      const pipe = new PassThrough();
      const [made, bytes] = await Promise.all([
        takeOrganisationOut(db, model, who.tenantId, pipe, {
          files: o.files,
          app: o.app,
          signal,
          ...(o.specdesk ? { specdesk: o.specdesk } : {}),
        }).catch((e: unknown) => {
          pipe.destroy(e as Error);
          throw e;
        }),
        o.files.putStream(key, pipe),
      ]);
      const kept = await db.transaction(async (tx) => {
        const rows = await tx.query(sql`UPDATE sd_core.take_outs SET status = 'ready',
            bytes = ${bytes}, files = ${made.files}, missing = ${made.missing},
            expires_at = now() + make_interval(hours => ${TAKE_OUT_HOURS})
          WHERE id = ${id} AND status = 'running' RETURNING id`);
        if (rows.length) await tell(tx, who, id, 'me');
        return rows.length > 0;
      });
      // Taken back meanwhile.
      if (!kept) await o.files.delete(key);
    } catch (e) {
      await o.files.delete(key).catch(() => undefined);
      await db
        .query(
          sql`UPDATE sd_core.take_outs SET status = 'failed'
          WHERE id = ${id} AND status = 'running'`,
        )
        .catch(() => undefined);
      if (!signal.aborted) o.onError?.(e);
    } finally {
      clearInterval(alive);
    }
  }

  const shown = sql`id, CASE WHEN ${STALE} THEN 'failed' ELSE status END AS status, asked_at,
    expires_at, bytes::float8 AS bytes, files, missing`;

  return {
    /** The latest one of the admin. */
    async mine(who: Who): Promise<TakeOut | null> {
      const [row] = await db.query<TakeOut & Record<string, unknown>>(sql`
        SELECT ${shown} FROM sd_core.take_outs WHERE tenant_id = ${who.tenantId}
          AND user_id = ${who.userId} AND app = ${app}
          AND (expires_at IS NULL OR expires_at > now()) ORDER BY asked_at DESC LIMIT 1`);
      return row ?? null;
    },

    /** Starts one; the one before of the same admin goes. */
    async ask(who: Who): Promise<TakeOut> {
      const id = uuidv7();
      const old = await db.transaction(async (tx) => {
        await tx.query(sql`SELECT 1 FROM sd_core.tenants WHERE id = ${who.tenantId} FOR UPDATE`);
        const running = await tx.query(sql`SELECT 1 FROM sd_core.take_outs
          WHERE tenant_id = ${who.tenantId} AND status = 'running' AND NOT (${STALE})`);
        if (running.length)
          throw new PlatformError('take_out', 'PL047', 'one is being made for the organisation');
        const gone = await tx.query<{ id: string }>(sql`DELETE FROM sd_core.take_outs
          WHERE tenant_id = ${who.tenantId} AND user_id = ${who.userId} AND app = ${app}
          RETURNING id`);
        await tx.query(sql`INSERT INTO sd_core.take_outs (id, tenant_id, user_id, app, status)
          VALUES (${id}, ${who.tenantId}, ${who.userId}, ${app}, 'running')`);
        await note(tx, who, id, 'insert', 'asked');
        await tell(tx, who, id, 'others');
        return gone;
      });
      for (const r of old) await o.files.delete(keyOf(who.tenantId, r.id));
      const stop = new AbortController();
      const done = make(who, id, stop.signal).finally(() => making.delete(id));
      making.set(id, { stop, done });
      return (await this.mine(who))!;
    },

    /** Opens the file once within a minute; the caller has asked for the password. */
    async ticket(who: Who, id: string): Promise<string> {
      const ticket = randomBytes(32).toString('base64url');
      const rows = isUuid(id)
        ? await db.query(sql`UPDATE sd_core.take_outs SET ticket_hash = ${hash(ticket)},
              ticket_until = now() + make_interval(secs => ${TICKET_SECONDS})
            WHERE id = ${id} AND tenant_id = ${who.tenantId} AND user_id = ${who.userId}
              AND app = ${app} AND status = 'ready' AND expires_at > now() RETURNING id`)
        : [];
      if (!rows.length) throw new PlatformError('take_out', 'PL048', 'no file is ready');
      return ticket;
    },

    async open(who: Who, id: string, ticket: string): Promise<{ stream: Readable; bytes: number }> {
      const gone = () => new PlatformError('take_out', 'PL048', 'no file, or the ticket was used');
      if (!isUuid(id)) throw gone();
      const row = await db.transaction(async (tx) => {
        const [r] = await tx.query(sql`UPDATE sd_core.take_outs SET ticket_hash = NULL
          WHERE id = ${id} AND tenant_id = ${who.tenantId} AND user_id = ${who.userId}
            AND app = ${app} AND status = 'ready' AND expires_at > now()
            AND ticket_hash = ${hash(ticket)} AND ticket_until > now() RETURNING id`);
        if (r) await note(tx, who, id, 'update', 'fetched');
        return r;
      });
      const file = row && (await o.files.getStream(keyOf(who.tenantId, id)));
      if (!file) throw gone();
      return file;
    },

    /** Deletes the file, or stops making it. */
    async remove(who: Who, id: string): Promise<void> {
      if (!isUuid(id)) return;
      const done = await db.transaction(async (tx) => {
        const rows = await tx.query(sql`DELETE FROM sd_core.take_outs WHERE id = ${id}
          AND tenant_id = ${who.tenantId} AND user_id = ${who.userId} AND app = ${app}
          RETURNING id`);
        if (rows.length) await note(tx, who, id, 'delete', 'deleted');
        return rows.length > 0;
      });
      if (!done) return;
      making.get(id)?.stop.abort();
      await making.get(id)?.done;
      await o.files.delete(keyOf(who.tenantId, id));
    },

    /** Stops what is being made here (the server ends). */
    async stop(): Promise<void> {
      for (const m of making.values()) m.stop.abort();
      await Promise.all([...making.values()].map((m) => m.done));
    },
    /** Waits for what is being made here (tests). */
    async settled(): Promise<void> {
      await Promise.all([...making.values()].map((m) => m.done));
    },
  };
}
export type TakeOuts = ReturnType<typeof createTakeOuts>;

/** Removes files after their two days, and what a server that ended left behind; hourly. */
export function takeOutsJob(db: Db, app: string, files: FileStore): SystemJob {
  return {
    name: TAKE_OUT_JOB,
    cron: '25 * * * *',
    run: async () => {
      const rows = await db.query<{ id: string; tenant_id: string }>(sql`
        DELETE FROM sd_core.take_outs WHERE app = ${app} AND (expires_at < now()
          OR (status = 'failed' OR ${STALE}) AND asked_at < now() - interval '1 day')
        RETURNING id, tenant_id`);
      for (const r of rows) await files.delete(keyOf(r.tenant_id, r.id));
    },
  };
}
