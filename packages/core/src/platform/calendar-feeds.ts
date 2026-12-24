// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Addresses of calendars for other programs (faz-24/05, D-257). An address carries a secret key,
 * of which only the hash is kept, and shows what its person may read at that moment.
 */
import { createHash, randomBytes } from 'node:crypto';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import type { Ctx } from '../data/records.js';
import { isUuid, uuidv7 } from '../data/uuid.js';
import { PlatformError } from './service.js';

/** Addresses one person can have. */
export const CALENDAR_FEEDS_MAX = 20;

export type CalendarFeedInput = {
  object: string;
  view: string;
  /** Filters on top of the view's own, as in its address. */
  query: string;
};

export type CalendarFeed = CalendarFeedInput & {
  id: string;
  created_at: string;
  /** When a program last asked for it, to the hour. */
  last_read_at: string | null;
};

/** A feed as a program asks for it, with the rights its person has now. */
export interface OpenFeed extends CalendarFeedInput {
  id: string;
  ctx: Ctx;
  lang: string | null;
  /** The person can no longer sign in, or left. */
  ended: boolean;
}

const hash = (key: string) => createHash('sha256').update(key).digest('hex');
const COLS = sql`id, object, view, query, created_at, last_read_at`;

export function createCalendarFeeds(db: Db, app: string) {
  const mine = (ctx: Ctx) => sql`tenant_id = ${ctx.tenantId} AND user_id = ${ctx.userId ?? null}
    AND app = ${app}`;
  return {
    list: (ctx: Ctx): Promise<CalendarFeed[]> =>
      db.query<CalendarFeed>(
        sql`SELECT ${COLS} FROM sd_core.calendar_feeds WHERE ${mine(ctx)} ORDER BY id`,
      ),

    /** The key is given once. The caller checks that the view can be read. */
    create: (ctx: Ctx, i: CalendarFeedInput): Promise<{ feed: CalendarFeed; key: string }> =>
      db.transaction(async (tx) => {
        // One at a time per person, so the limit holds.
        await tx.query(sql`SELECT 1 FROM sd_core.memberships
          WHERE tenant_id = ${ctx.tenantId} AND user_id = ${ctx.userId!} FOR UPDATE`);
        const [n] = await tx.query<{ n: number }>(
          sql`SELECT count(*)::int AS n FROM sd_core.calendar_feeds WHERE ${mine(ctx)}`,
        );
        if (n!.n >= CALENDAR_FEEDS_MAX)
          throw new PlatformError('calendar', 'PL039', `${CALENDAR_FEEDS_MAX} addresses at most`);
        const key = `sdc_${randomBytes(32).toString('base64url')}`;
        const [feed] = await tx.query<CalendarFeed>(sql`INSERT INTO sd_core.calendar_feeds
            (id, tenant_id, user_id, app, object, view, query, key_hash)
          VALUES (${uuidv7()}, ${ctx.tenantId}, ${ctx.userId!}, ${app}, ${i.object}, ${i.view},
            ${i.query}, ${hash(key)}) RETURNING ${COLS}`);
        return { feed: feed!, key };
      }),

    async remove(ctx: Ctx, id: string): Promise<void> {
      const gone = isUuid(id)
        ? await db.query(
            sql`DELETE FROM sd_core.calendar_feeds WHERE ${mine(ctx)} AND id = ${id} RETURNING id`,
          )
        : [];
      if (!gone.length)
        throw new PlatformError('calendar', 'PL040', `calendar address ${id} not found`);
    },

    /** Undefined: no such address, or it was taken back. */
    async open(key: string): Promise<OpenFeed | undefined> {
      const [r] = await db.query<
        CalendarFeedInput & {
          id: string;
          tenant_id: string;
          user_id: string;
          lang: string | null;
          roles: string[] | null;
        }
      >(sql`SELECT f.id, f.object, f.view, f.query, f.tenant_id, f.user_id, u.lang, m.roles
        FROM sd_core.calendar_feeds f
        JOIN sd_core.users u ON u.id = f.user_id
        LEFT JOIN sd_core.memberships m
          ON m.user_id = f.user_id AND m.tenant_id = f.tenant_id AND m.active AND u.active
        WHERE f.key_hash = ${hash(key)} AND f.app = ${app}`);
      if (!r) return undefined;
      await db.query(sql`UPDATE sd_core.calendar_feeds SET last_read_at = date_trunc('hour', now())
        WHERE id = ${r.id} AND last_read_at IS DISTINCT FROM date_trunc('hour', now())`);
      return {
        id: r.id,
        object: r.object,
        view: r.view,
        query: r.query,
        lang: r.lang,
        ended: r.roles === null,
        ctx: { tenantId: r.tenant_id, userId: r.user_id, roles: r.roles ?? [] },
      };
    },
  };
}
export type CalendarFeeds = ReturnType<typeof createCalendarFeeds>;
